// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC4626} from "@openzeppelin/contracts/token/ERC20/extensions/ERC4626.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IStrategy} from "./interfaces/IStrategy.sol";

/// @title YieldVault
/// @notice ERC-4626 vault that routes deposits into a single yield strategy and
///         charges a performance fee on profit.
/// @dev Yield shows up as a rising share price, so there is no claim function.
///      The platform's fee is netted out of the share price as profit accrues and
///      collected on every deposit, withdrawal and harvest, so nobody can dodge it
///      by leaving before a harvest.
contract YieldVault is ERC4626, Ownable, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using Math for uint256;

    uint256 private constant BPS = 10_000;

    /// @notice Ceiling on the performance fee an owner can set (30%).
    uint256 public constant MAX_PERFORMANCE_FEE_BPS = 3_000;

    IStrategy public strategy;

    /// @notice Where performance fees are sent.
    address public treasury;

    /// @notice Share of profit taken as a performance fee, in basis points.
    uint256 public performanceFeeBps;

    /// @notice Maximum total assets the vault accepts. Zero means no cap.
    uint256 public depositCap;

    /// @notice Assets the vault is accountable for excluding unharvested profit.
    /// @dev Profit = gross assets - lastTotalAssets. Moves with deposits and
    ///      withdrawals so user flows are never mistaken for yield.
    uint256 public lastTotalAssets;

    /// @notice What each holder has put in, net of what they have taken out.
    /// @dev Lets the dashboard show the yield a position has earned without
    ///      replaying the event log, which some RPC plans will not serve.
    ///      Not used in any accounting: shares alone decide what a holder owns.
    mapping(address owner => uint256 assets) public principalOf;

    /// @notice Running total of performance fees paid out, for the dashboard.
    uint256 public totalFeesCollected;

    event StrategyUpdated(address indexed oldStrategy, address indexed newStrategy);
    event TreasuryUpdated(address indexed oldTreasury, address indexed newTreasury);
    event PerformanceFeeUpdated(uint256 oldFeeBps, uint256 newFeeBps);
    event DepositCapUpdated(uint256 oldCap, uint256 newCap);
    event Harvested(address indexed caller, uint256 profit, uint256 fee, uint256 totalAssetsAfter);
    event EmergencyExit(uint256 withdrawn);

    error FeeTooHigh(uint256 feeBps, uint256 maxFeeBps);
    error ZeroAddress();
    error AssetMismatch(address vaultAsset, address strategyAsset);
    error VaultMismatch(address expected, address actual);
    error InsufficientLiquidity(uint256 requested, uint256 available);

    constructor(
        IERC20 asset_,
        string memory name_,
        string memory symbol_,
        address initialOwner,
        address treasury_,
        uint256 performanceFeeBps_,
        uint256 depositCap_
    ) ERC20(name_, symbol_) ERC4626(asset_) Ownable(initialOwner) {
        if (treasury_ == address(0)) revert ZeroAddress();
        if (performanceFeeBps_ > MAX_PERFORMANCE_FEE_BPS) {
            revert FeeTooHigh(performanceFeeBps_, MAX_PERFORMANCE_FEE_BPS);
        }
        treasury = treasury_;
        performanceFeeBps = performanceFeeBps_;
        depositCap = depositCap_;
    }

    // ---------------------------------------------------------------------
    // Accounting
    // ---------------------------------------------------------------------

    /// @notice Idle assets in the vault plus everything the strategy holds.
    function grossAssets() public view returns (uint256) {
        uint256 idle = IERC20(asset()).balanceOf(address(this));
        if (address(strategy) == address(0)) return idle;
        return idle + strategy.totalAssets();
    }

    /// @notice What belongs to depositors: everything held, less the fee owed on
    ///         profit that has not been collected yet.
    function totalAssets() public view override returns (uint256) {
        return grossAssets() - pendingFee();
    }

    /// @notice Profit earned since the last harvest, before fees.
    function pendingProfit() public view returns (uint256) {
        uint256 total = grossAssets();
        return total > lastTotalAssets ? total - lastTotalAssets : 0;
    }

    /// @notice Fee that a harvest would take right now.
    function pendingFee() public view returns (uint256) {
        return (pendingProfit() * performanceFeeBps) / BPS;
    }

    /// @notice Assets one whole share is currently worth.
    function sharePrice() external view returns (uint256) {
        return convertToAssets(10 ** decimals());
    }

    /// @dev Virtual shares and assets, which is OpenZeppelin's mitigation for the
    ///      inflation/donation attack on a near-empty vault.
    function _decimalsOffset() internal pure override returns (uint8) {
        return 12;
    }

    // ---------------------------------------------------------------------
    // Limits
    // ---------------------------------------------------------------------

    function maxDeposit(address) public view override returns (uint256) {
        if (paused()) return 0;
        if (depositCap == 0) return type(uint256).max;
        uint256 total = totalAssets();
        return total >= depositCap ? 0 : depositCap - total;
    }

    function maxMint(address receiver) public view override returns (uint256) {
        uint256 assets = maxDeposit(receiver);
        return assets == type(uint256).max ? type(uint256).max : _convertToShares(assets, Math.Rounding.Floor);
    }

    /// @notice Capped by what the strategy can actually return right now.
    function maxWithdraw(address owner) public view override returns (uint256) {
        uint256 owned = super.maxWithdraw(owner);
        uint256 liquid = _liquidAssets();
        return owned < liquid ? owned : liquid;
    }

    function maxRedeem(address owner) public view override returns (uint256) {
        uint256 owned = super.maxRedeem(owner);
        uint256 liquidShares = _convertToShares(_liquidAssets(), Math.Rounding.Floor);
        return owned < liquidShares ? owned : liquidShares;
    }

    // ---------------------------------------------------------------------
    // User entry points (reentrancy-guarded)
    // ---------------------------------------------------------------------

    function deposit(uint256 assets, address receiver) public override nonReentrant returns (uint256) {
        return super.deposit(assets, receiver);
    }

    function mint(uint256 shares, address receiver) public override nonReentrant returns (uint256) {
        return super.mint(shares, receiver);
    }

    function withdraw(uint256 assets, address receiver, address owner) public override nonReentrant returns (uint256) {
        return super.withdraw(assets, receiver, owner);
    }

    function redeem(uint256 shares, address receiver, address owner) public override nonReentrant returns (uint256) {
        return super.redeem(shares, receiver, owner);
    }

    // ---------------------------------------------------------------------
    // Harvest
    // ---------------------------------------------------------------------

    /// @notice Collect the performance fee on profit earned so far.
    /// @dev Open to anyone, so a keeper can run it. The fee is already excluded
    ///      from the share price, so calling this never moves it.
    function harvest() external nonReentrant returns (uint256 profit, uint256 fee) {
        return _collectFee();
    }

    // ---------------------------------------------------------------------
    // Admin
    // ---------------------------------------------------------------------

    /// @notice Point the vault at a strategy, moving funds out of the old one.
    function setStrategy(IStrategy newStrategy) external onlyOwner {
        if (address(newStrategy) != address(0)) {
            if (newStrategy.asset() != asset()) revert AssetMismatch(asset(), newStrategy.asset());
            if (newStrategy.vault() != address(this)) revert VaultMismatch(address(this), newStrategy.vault());
        }

        IStrategy old = strategy;
        if (address(old) != address(0)) old.divestAll();

        strategy = newStrategy;
        _pushToStrategy();

        emit StrategyUpdated(address(old), address(newStrategy));
    }

    function setTreasury(address newTreasury) external onlyOwner {
        if (newTreasury == address(0)) revert ZeroAddress();
        _collectFee(); // fees earned so far belong to the old treasury
        address old = treasury;
        treasury = newTreasury;
        emit TreasuryUpdated(old, newTreasury);
    }

    function setPerformanceFee(uint256 newFeeBps) external onlyOwner {
        if (newFeeBps > MAX_PERFORMANCE_FEE_BPS) revert FeeTooHigh(newFeeBps, MAX_PERFORMANCE_FEE_BPS);
        _collectFee(); // the new rate applies from now on, never to past profit
        uint256 old = performanceFeeBps;
        performanceFeeBps = newFeeBps;
        emit PerformanceFeeUpdated(old, newFeeBps);
    }

    function setDepositCap(uint256 newCap) external onlyOwner {
        uint256 old = depositCap;
        depositCap = newCap;
        emit DepositCapUpdated(old, newCap);
    }

    /// @notice Stop new deposits. Withdrawals stay open.
    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    /// @notice Pause and pull every asset back into the vault so holders can exit.
    function emergencyExit() external onlyOwner {
        if (!paused()) _pause();
        uint256 withdrawn;
        if (address(strategy) != address(0)) withdrawn = strategy.divestAll();
        emit EmergencyExit(withdrawn);
    }

    // ---------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------

    function _deposit(address caller, address receiver, uint256 assets, uint256 shares) internal override {
        _collectFee();
        super._deposit(caller, receiver, assets, shares);
        lastTotalAssets += assets;
        principalOf[receiver] += assets;
        _pushToStrategy();
    }

    function _withdraw(address caller, address receiver, address owner, uint256 assets, uint256 shares)
        internal
        override
    {
        // Pull the payout and the fee out of the strategy in one go. Collecting
        // the fee first would be a separate withdrawal, and each withdrawal
        // rounds the pool's scaled balance in the pool's favour: the second
        // would then come up a unit or two short of what this exit was quoted.
        _makeIdle(assets + pendingFee());
        _collectFee();
        uint256 totalBefore = totalAssets();

        uint256 available = _makeIdle(assets);
        if (available < assets) revert InsufficientLiquidity(assets, available);

        // Shrink the baseline in proportion, so the profit left behind for the
        // remaining holders is unchanged by this exit.
        if (totalBefore > 0) {
            lastTotalAssets = lastTotalAssets.mulDiv(totalBefore - assets, totalBefore);
        }

        // Take the same proportion off what this holder put in as the shares
        // being burned are of what they hold, so `principalOf` keeps tracking
        // the cost of the position that is left.
        uint256 held = balanceOf(owner);
        principalOf[owner] = held > shares ? principalOf[owner].mulDiv(held - shares, held) : 0;

        // Idle funds are deliberately not re-invested here: after an emergency exit
        // that would send the remaining holders' money back into the pool.
        super._withdraw(caller, receiver, owner, assets, shares);

        if (totalSupply() == 0) _sweepDust();
    }

    /// @dev Send the fee on accrued profit to the treasury and reset the baseline.
    ///      Leaves `totalAssets()` unchanged, so share quotes stay exact.
    function _collectFee() private returns (uint256 profit, uint256 fee) {
        profit = pendingProfit();
        if (profit == 0) return (0, 0);

        fee = pendingFee();
        // Too little profit to charge yet: let it build rather than waive it.
        if (fee == 0 && performanceFeeBps > 0) return (0, 0);
        // Pool short on liquidity: the fee stays owed.
        if (_makeIdle(fee) < fee) return (0, 0);

        uint256 gross = grossAssets();
        lastTotalAssets = gross - fee;
        if (fee > 0) {
            totalFeesCollected += fee;
            IERC20(asset()).safeTransfer(treasury, fee);
        }
        emit Harvested(msg.sender, profit, fee, gross - fee);
    }

    /// @dev Rounding leaves a few units behind when the last holder exits. With no
    ///      shares outstanding they would distort the next share price.
    function _sweepDust() private {
        if (address(strategy) != address(0)) strategy.divestAll();
        uint256 dust = IERC20(asset()).balanceOf(address(this));
        lastTotalAssets = grossAssets() - dust;
        if (dust > 0) IERC20(asset()).safeTransfer(treasury, dust);
    }

    /// @dev Send the vault's idle balance to the strategy and put it to work.
    function _pushToStrategy() private {
        if (address(strategy) == address(0)) return;
        IERC20 token = IERC20(asset());
        uint256 idle = token.balanceOf(address(this));
        if (idle == 0) return;
        token.safeTransfer(address(strategy), idle);
        strategy.invest();
    }

    /// @dev Ensure `amount` sits in the vault, divesting if needed.
    /// @return The idle balance available afterwards, capped at `amount`.
    function _makeIdle(uint256 amount) private returns (uint256) {
        IERC20 token = IERC20(asset());
        uint256 idle = token.balanceOf(address(this));
        if (idle >= amount) return amount;

        if (address(strategy) != address(0)) {
            strategy.divest(amount - idle);
            idle = token.balanceOf(address(this));
        }
        return idle < amount ? idle : amount;
    }

    /// @dev Assets that could be paid out immediately.
    function _liquidAssets() private view returns (uint256) {
        uint256 liquid = IERC20(asset()).balanceOf(address(this));
        if (address(strategy) != address(0)) liquid += strategy.liquidAssets();
        uint256 owed = pendingFee(); // collected first on any withdrawal
        return liquid > owed ? liquid - owed : 0;
    }
}
