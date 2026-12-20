// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import "forge-std/Script.sol";
import {INSRegistryIgraV2} from "../src/INSRegistryIgraV2.sol";
import {INSResolverV2} from "../src/INSResolverV2.sol";
import {INSReverseResolver} from "../src/INSReverseResolver.sol";

/**
 * @title DeployGalleonTestnet
 * @notice Deploys the same three contracts integrators read on mainnet
 *         (INSRegistryIgraV2, INSResolverV2, INSReverseResolver) to the
 *         Igra Galleon testnet (chain 38836), then sets every Forever
 *         length tier to 0 so testnet names are free (gas only).
 *
 *         Differences from mainnet, on purpose:
 *           - Forever pricing is 0 for every length. Annual pricing keeps
 *             the mainnet defaults (the testnet page mints Forever only).
 *           - The deployer stays owner (no Safe on testnet).
 *           - There is no V1 registry on testnet. The constructor needs a
 *             non-zero address, so a burn address is passed and
 *             claimV1Forever() always reverts there.
 *
 *         Reads PRIVATE_KEY (a testnet-only deployer).
 *
 * @dev    Galleon needs legacy gas at about 2000 gwei or more:
 *
 *         forge script script/DeployGalleonTestnet.s.sol:DeployGalleonTestnet \
 *             --rpc-url https://galleon-testnet.igralabs.com:8545 \
 *             --broadcast --legacy --slow --with-gas-price 2200000000000
 */
contract DeployGalleonTestnet is Script {
    uint256 internal constant GALLEON_CHAIN_ID = 38836;
    address internal constant NO_V1_REGISTRY = 0x000000000000000000000000000000000000dEaD;

    function run() external {
        require(block.chainid == GALLEON_CHAIN_ID, "DeployGalleonTestnet: not Galleon testnet (38836)");
        uint256 pk = vm.envUint("PRIVATE_KEY");

        vm.startBroadcast(pk);
        INSRegistryIgraV2 registry = new INSRegistryIgraV2(NO_V1_REGISTRY);
        INSResolverV2 resolver = new INSResolverV2(address(registry));
        INSReverseResolver reverseResolver = new INSReverseResolver(address(registry));
        for (uint8 bucket = 1; bucket <= 5; ++bucket) {
            registry.setLengthPrice(bucket, 0);
        }
        vm.stopBroadcast();

        console.log("INSRegistryIgraV2:  ", address(registry));
        console.log("INSResolverV2:      ", address(resolver));
        console.log("INSReverseResolver: ", address(reverseResolver));
        console.log("Owner:              ", registry.owner());
        console.log("Forever price (5+): ", registry.lengthPrice(5));
    }
}
