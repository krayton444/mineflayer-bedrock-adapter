# Implementation Status

Tracks every GameAdapter method's implementation status in BedrockAdapter.

| Method | Phase | Status | Issue | PR | Notes |
|--------|-------|--------|-------|-----|-------|
| connect | 1 | done | - | - | Xbox Live auth via bedrock-protocol |
| disconnect | 1 | done | - | - | |
| sendChat | 1 | done | - | - | text + command_request packets |
| sendPosition | 1 | done | - | - | move_player with float positions |
| sendArmSwing | 1 | done | - | - | animate packet (no off-hand distinction) |
| sendSneak | 1 | done | - | - | player_action start/stop_sneak |
| sendSprint | 1 | done | - | - | player_action start/stop_sprint |
| sendJump | 1 | done | - | - | player_action jump |
| sendDigStart | 2 | done | - | - | player_action start_break |
| sendDigCancel | 2 | done | - | - | player_action abort_break |
| sendDigFinish | 2 | done | - | - | player_action stop_break |
| sendPlace | 2 | done | - | - | inventory_transaction item_use |
| sendEntityInteract | 2 | done | - | - | inventory_transaction item_use_on_entity |
| sendEntityAttack | 2 | done | - | - | inventory_transaction item_use_on_entity |
| getBlock | 2 | not-started | - | - | Needs prismarine-world Bedrock support |
| getEntity | 2 | not-started | - | - | Needs entity tracker |
| findBlocks | 2 | not-started | - | - | Needs prismarine-world Bedrock support |
| sendInventoryTransaction | 3 | done | - | - | move/drop/swap/use/craft via item_stack_request |
| sendWindowClose | 3 | done | - | - | container_close packet |
| getInventory | 3 | done | - | - | Via BedrockInventoryTracker |
| getHeldItem | 3 | done | - | - | Via BedrockInventoryTracker |
| sendHotbarSelect | 3 | done | - | - | mob_equipment packet |
| sendUseItem | 3 | done | - | - | inventory_transaction item_use in air |
| sendDropItem | 3 | done | - | - | Via item_stack_request drop action |
| sendMount | 4 | done | - | - | interact packet with ride action |
| sendDismount | 4 | done | - | - | interact packet with leave_vehicle action |
| sendSteerVehicle | 4 | done | - | - | player_input packet |
