// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IStrategy} from "../interfaces/IStrategy.sol";
import {MockLendingPool} from "../mocks/MockLendingPool.sol";

/// @title LendingStrategy
/// @notice Supplies the vault's assets to a lending pool and reports the position back.
/// @dev Holds no strategy logic beyond supply/withdraw; the yield accrues inside
///      the pool, so `totalAssets()` grows on its own with no harvest transaction.
contract LendingStrategy is IStrategy {
    using SafeERC20 for IERC20;

    IERC20 private immutable _asset;
    address private immutable _vault;
    MockLendingPool public immutable pool;

    event Invested(uint256 amount);
    event Divested(uint256 requested, uint256 withdrawn);

    error OnlyVault(address caller);
    error ZeroAddress();

    modifier onlyVault() {
        if (msg.sender != _vault) revert OnlyVault(msg.sender);
        _;
    }

    constructor(address vault_, MockLendingPool pool_) {
        if (vault_ == address(0) || address(pool_) == address(0)) revert ZeroAddress();
        _vault = vault_;
        pool = pool_;
        _asset = pool_.asset();
    }

    function asset() external view returns (address) {
        return address(_asset);
    }

    function vault() external view returns (address) {
        return _vault;
    }

    /// @notice Idle balance plus the supplied position, interest included.
    function totalAssets() public view returns (uint256) {
        return _asset.balanceOf(address(this)) + pool.balanceOf(address(this));
    }

    /// @notice What the strategy could hand back right now, given pool liquidity.
    function liquidAssets() external view returns (uint256) {
        uint256 supplied = pool.balanceOf(address(this));
        uint256 liquidity = pool.availableLiquidity();
        uint256 withdrawable = supplied < liquidity ? supplied : liquidity;
        return _asset.balanceOf(address(this)) + withdrawable;
    }

    /// @notice Assets sitting here but not yet supplied to the pool.
    function idleAssets() external view returns (uint256) {
        return _asset.balanceOf(address(this));
    }

    /// @notice Assets supplied to the pool, interest included.
    function investedAssets() external view returns (uint256) {
        return pool.balanceOf(address(this));
    }

    function invest() external onlyVault {
        uint256 idle = _asset.balanceOf(address(this));
        if (idle == 0) return;
        _asset.forceApprove(address(pool), idle);
        pool.supply(idle);
        emit Invested(idle);
    }

    function divest(uint256 amount) external onlyVault returns (uint256) {
        return _divest(amount);
    }

    function divestAll() external onlyVault returns (uint256) {
        return _divest(totalAssets());
    }

    function _divest(uint256 amount) private returns (uint256) {
        if (amount == 0) return 0;

        uint256 idle = _asset.balanceOf(address(this));
        if (idle < amount) {
            uint256 needed = amount - idle;
            uint256 supplied = pool.balanceOf(address(this));
            uint256 liquidity = pool.availableLiquidity();

            // Take what the pool can actually give rather than reverting; the
            // vault decides whether the shortfall is acceptable.
            if (needed > supplied) needed = supplied;
            if (needed > liquidity) needed = liquidity;
            if (needed > 0) pool.withdraw(needed);

            idle = _asset.balanceOf(address(this));
        }

        uint256 withdrawn = amount < idle ? amount : idle;
        if (withdrawn > 0) _asset.safeTransfer(_vault, withdrawn);

        emit Divested(amount, withdrawn);
        return withdrawn;
    }
}
