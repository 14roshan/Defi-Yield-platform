// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// @title MockLendingPool
/// @notice Demo stand-in for Aave V3. Suppliers earn interest at a configurable
///         annual-equivalent rate, paid out of a reserve the owner funds.
/// @dev Two things make this a demo and not a lending market: the rate is a dial
///      rather than something borrowers set, and a "year" can be compressed to
///      minutes so yield is visible while someone is watching.
///
///      Interest is tracked with a single growth index, the way Aave tracks its
///      liquidity index. Each supplier holds a scaled balance, so one index
///      update settles everybody at once. That matters because the rate and the
///      year length can change: settling first means the old rate applies to the
///      time it was actually in force, and no interest is counted twice.
contract MockLendingPool is Ownable {
    using SafeERC20 for IERC20;
    using Math for uint256;

    uint256 private constant BPS = 10_000;
    uint256 private constant RAY = 1e27;

    uint256 public constant MAX_APR_BPS = 5_000; // 50%, keeps the demo plausible
    uint256 public constant MAX_TIME_JUMP = 365 days;
    uint256 public constant MIN_YEAR_SECONDS = 60; // a one-minute year
    uint256 public constant MAX_YEAR_SECONDS = 365 days; // real time

    IERC20 public immutable asset;

    /// @notice Annual-equivalent rate paid to suppliers, in basis points.
    /// @dev 800 means a depositor earns 8% per simulated year, which is
    ///      `secondsPerYear` of real time, not 8% a year in practice.
    uint256 public aprBps;

    /// @notice Real seconds that count as one simulated year.
    /// @dev At the demo default of 300, 1,000 USDC at 800 bps earns 80 USDC
    ///      every five minutes of block time, with nobody touching anything.
    uint256 public secondsPerYear;

    /// @notice Demo only: seconds the owner has skipped ahead.
    uint256 public timeOffset;

    /// @notice Growth factor since launch, scaled by 1e27.
    uint256 public index = RAY;

    /// @notice The clock reading when `index` was last written.
    uint256 public lastUpdate;

    /// @notice Sum of every supplier's scaled balance.
    uint256 public totalScaled;

    mapping(address account => uint256 scaled) private _scaled;

    event Supplied(address indexed account, uint256 amount, uint256 balanceAfter);
    event Withdrawn(address indexed account, uint256 amount, uint256 balanceAfter);
    event AprUpdated(uint256 oldAprBps, uint256 newAprBps);
    event YieldPeriodUpdated(uint256 oldSeconds, uint256 newSeconds);
    event ReserveFunded(address indexed from, uint256 amount);
    event TimeAdvanced(uint256 secondsAdded, uint256 totalOffset);

    error AprTooHigh(uint256 aprBps, uint256 maxAprBps);
    error YieldPeriodOutOfRange(uint256 secondsPerYear, uint256 min, uint256 max);
    error ZeroAmount();
    error InsufficientBalance(uint256 requested, uint256 available);
    error InsufficientLiquidity(uint256 requested, uint256 available);
    error TimeJumpTooLarge(uint256 secondsToAdd, uint256 maxSeconds);

    constructor(IERC20 asset_, uint256 aprBps_, uint256 secondsPerYear_, address initialOwner)
        Ownable(initialOwner)
    {
        if (aprBps_ > MAX_APR_BPS) revert AprTooHigh(aprBps_, MAX_APR_BPS);
        _requireValidPeriod(secondsPerYear_);
        asset = asset_;
        aprBps = aprBps_;
        secondsPerYear = secondsPerYear_;
        lastUpdate = block.timestamp;
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @notice The clock this pool accrues against, including any skipped time.
    function currentTime() public view returns (uint256) {
        return block.timestamp + timeOffset;
    }

    /// @notice The growth index brought up to now, without writing it.
    function currentIndex() public view returns (uint256) {
        uint256 nowTime = currentTime();
        // With nothing supplied there is nobody to pay, so the index stands still.
        if (nowTime <= lastUpdate || aprBps == 0 || totalScaled == 0) return index;
        uint256 elapsed = nowTime - lastUpdate;
        return index + index.mulDiv(aprBps * elapsed, BPS * secondsPerYear);
    }

    /// @notice Supplier balance including interest accrued up to now.
    function balanceOf(address account) public view returns (uint256) {
        return _scaled[account].mulDiv(currentIndex(), RAY);
    }

    /// @notice Interest this account has earned since the index was last written.
    function pendingInterest(address account) external view returns (uint256) {
        uint256 settled = _scaled[account].mulDiv(index, RAY);
        uint256 live = balanceOf(account);
        return live > settled ? live - settled : 0;
    }

    /// @notice Everything the pool owes its suppliers right now.
    function totalSupplied() public view returns (uint256) {
        return totalScaled.mulDiv(currentIndex(), RAY);
    }

    /// @notice Assets the pool can pay out right now.
    function availableLiquidity() public view returns (uint256) {
        return asset.balanceOf(address(this));
    }

    /// @notice How far the reserve falls short of what is owed, if at all.
    /// @dev Worth watching: a compressed year makes interest build quickly, and
    ///      the pool can only pay out what it actually holds.
    function reserveShortfall() external view returns (uint256) {
        uint256 owed = totalSupplied();
        uint256 held = availableLiquidity();
        return owed > held ? owed - held : 0;
    }

    // ---------------------------------------------------------------------
    // Supply and withdraw
    // ---------------------------------------------------------------------

    function supply(uint256 amount) external {
        if (amount == 0) revert ZeroAmount();
        _settle();

        // Rounds down, so a supplier never gains from the conversion.
        uint256 scaled = amount.mulDiv(RAY, index);
        _scaled[msg.sender] += scaled;
        totalScaled += scaled;

        asset.safeTransferFrom(msg.sender, address(this), amount);
        emit Supplied(msg.sender, amount, balanceOf(msg.sender));
    }

    function withdraw(uint256 amount) external returns (uint256) {
        if (amount == 0) revert ZeroAmount();
        _settle();

        uint256 balance = _scaled[msg.sender].mulDiv(index, RAY);
        if (amount > balance) revert InsufficientBalance(amount, balance);

        uint256 liquidity = availableLiquidity();
        if (amount > liquidity) revert InsufficientLiquidity(amount, liquidity);

        // Rounds up, so the pool never loses to the conversion. Capped, because
        // rounding up on a full exit would otherwise burn more than is held.
        uint256 scaled = amount.mulDiv(RAY, index, Math.Rounding.Ceil);
        if (scaled > _scaled[msg.sender]) scaled = _scaled[msg.sender];
        _scaled[msg.sender] -= scaled;
        totalScaled -= scaled;

        asset.safeTransfer(msg.sender, amount);
        emit Withdrawn(msg.sender, amount, balanceOf(msg.sender));
        return amount;
    }

    /// @notice Top up the reserve that interest is paid from.
    /// @dev Anyone may fund it; the deploy script and the admin page do.
    function fundReserve(uint256 amount) external {
        if (amount == 0) revert ZeroAmount();
        asset.safeTransferFrom(msg.sender, address(this), amount);
        emit ReserveFunded(msg.sender, amount);
    }

    // ---------------------------------------------------------------------
    // Admin. Each of these settles first, so a change applies only from now on.
    // ---------------------------------------------------------------------

    function setApr(uint256 newAprBps) external onlyOwner {
        if (newAprBps > MAX_APR_BPS) revert AprTooHigh(newAprBps, MAX_APR_BPS);
        _settle();
        uint256 old = aprBps;
        aprBps = newAprBps;
        emit AprUpdated(old, newAprBps);
    }

    /// @notice Set how much real time counts as one simulated year.
    function setYieldPeriod(uint256 newSecondsPerYear) external onlyOwner {
        _requireValidPeriod(newSecondsPerYear);
        _settle();
        uint256 old = secondsPerYear;
        secondsPerYear = newSecondsPerYear;
        emit YieldPeriodUpdated(old, newSecondsPerYear);
    }

    /// @notice Demo only: bring the interest of `secondsToAdd` forward at once.
    /// @dev Kept alongside the compressed year for jumps the clock would take
    ///      too long to reach, such as a full simulated year on the spot.
    function advanceTime(uint256 secondsToAdd) external onlyOwner {
        if (secondsToAdd == 0 || secondsToAdd > MAX_TIME_JUMP) {
            revert TimeJumpTooLarge(secondsToAdd, MAX_TIME_JUMP);
        }
        _settle();
        timeOffset += secondsToAdd;
        emit TimeAdvanced(secondsToAdd, timeOffset);
    }

    // ---------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------

    /// @dev Writes the index up to now. Every supplier's balance moves with it,
    ///      so interest earned under the old settings is locked in before any
    ///      setting changes.
    function _settle() private {
        uint256 nowTime = currentTime();
        if (nowTime <= lastUpdate) return;
        index = currentIndex();
        lastUpdate = nowTime;
    }

    function _requireValidPeriod(uint256 value) private pure {
        if (value < MIN_YEAR_SECONDS || value > MAX_YEAR_SECONDS) {
            revert YieldPeriodOutOfRange(value, MIN_YEAR_SECONDS, MAX_YEAR_SECONDS);
        }
    }
}
