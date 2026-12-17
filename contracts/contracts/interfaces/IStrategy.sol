// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

/// @notice Minimal strategy interface used by YieldVault.
/// @dev Swapping MockLendingPool for real Aave V3 later means writing a new
///      contract against this same interface; the vault does not change.
interface IStrategy {
    /// @notice Underlying asset the strategy accepts (must match the vault's).
    function asset() external view returns (address);

    /// @notice Vault allowed to move funds in and out of this strategy.
    function vault() external view returns (address);

    /// @notice Assets held by the strategy, including yield accrued so far.
    function totalAssets() external view returns (uint256);

    /// @notice Of those assets, how much could be returned to the vault right now.
    /// @dev Lets the vault report an honest `maxWithdraw` when the yield source
    ///      is short on liquidity.
    function liquidAssets() external view returns (uint256);

    /// @notice Deploy any idle balance held by the strategy into the yield source.
    function invest() external;

    /// @notice Pull `amount` of assets out of the yield source and send them to the vault.
    /// @return withdrawn Amount actually sent (may be less if the source is short on liquidity).
    function divest(uint256 amount) external returns (uint256 withdrawn);

    /// @notice Pull everything back to the vault. Used on strategy migration and emergencies.
    function divestAll() external returns (uint256 withdrawn);
}
