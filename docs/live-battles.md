# Live Battle Tracker

Open Tools → Battle Tracker. A Google sign-in is required to create a live battle and to appear in its viewer list. Public battles can be viewed without signing in. The current DM edits the roster, advances turns, and rolls initiative. The original on-device tracker remains available through Local tracker.

## Initiative and turns

`1d20 + @wis_mod + @initiative`

The Initiative skill includes its calculated proficiency bonus and item bonuses. Advantage keeps the greater of two d20s. Disadvantage keeps the lesser. Click the die or the visible result to roll again. Right-click either or use its adjacent arrow to select a roll mode.

Order is descending total. Ties follow entry order. The turn advances through Fighting combatants, wrapping to the next round. Unknown, Stunned and Defeated entries skip turns.

## Visibility and AP

Every new combatant starts Unknown. Its Firestore document can be read only by the current DM. Choosing another status reveals it. Hiding or removing the current combatant clears the turn marker if applicable.

Click a combatant's name to open its sheet below the tracker. Linked sheets use the existing character's access and Save behavior. Instances copy the source sheet into the battle, with independent bars, spells, inventory and statuses. Quick Character creates a battle-only sheet from the entered name, AC, armor type, armor, HP, AP maxima and initiative bonus. The current DM can edit both types of battle-only sheets. Instance names increment even after an older instance is removed.

Click the Turn cell as DM to cycle Default → Hidden → Revealed. Default uses linked-sheet view permissions or current DM access for a battle-only sheet. Hidden masks AP for everyone in the tracker. Revealed shows AP to everyone who can see the combatant. The AP document is separately protected by Firestore rules. The current and maximum values appear as question marks and bars look full when AP is masked.

The Armor / HP column reads HP and Armor bars and the AC and Armor Type attributes. Armor Type codes 0–4 represent No armor, Light, Medium, Heavy and Encumbered. The Toolbox rolls an attribute or skill for the selected readable sheet, with normal, advantage or disadvantage and an extra modifier. Main attribute checks use the calculated modifier. Active flat status roll modifiers are included.

## Ending turns and battles

Next Turn applies the saved sheet’s End Turn rules to the selected character, or to the acting character when no sheet is selected. Start Turn only starts the encounter. Resource bars follow their configured reset trigger. Standard AP bars on older sheets without resource settings refill to their maximum at End Turn.

Remove applies End Battle to that character. Delete battle applies it to all remaining combatants before removing the battle. A linked character is updated only if the DM already has permission to edit it. The tracker reports read-only or unavailable sheets. A deletion interrupted by a connection error can be resumed from the battle.

## Viewers and DM transfer

Signed-in viewers appear while the page is sending presence updates. Closed or disconnected tabs expire after about 55 seconds. Select a present viewer and confirm to transfer control. Firestore checks current presence and switches the hidden data and write privileges to the new DM.

Deploy the updated Firestore rules and site build together. A battle’s current DM opening it migrates old combatants to the new AP layout. Players see those rows after migration. When the DM can still read the source of an old instance, the migration copies that sheet and preserves the instance’s stored AP.
