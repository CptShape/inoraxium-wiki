# Live Battle Tracker

Open Tools → Battle Tracker. A Google sign-in is required to create a live battle and to appear in its viewer list. Public battles can be viewed without signing in. The current DM edits the roster, advances turns, and rolls initiative. The original on-device tracker remains available through Local tracker.

## Initiative and turns

`1d20 + @wis_mod + @initiative`

A normal click uses the sheet's active roll modifiers and saved battle-start bonuses, including advantage. If an equipped item requires a choice before combat, the tracker opens the same setup as Play. The transaction applies the Reaction AP and reroll pool once. Later rolls reuse the choices. The explicit roll modes override automatic advantage. A read-only linked sheet must have its combat choices set by its owner.

The Initiative skill includes its calculated proficiency bonus and item bonuses. Advantage keeps the greater of two d20s. Disadvantage keeps the lesser. Click the die or the visible result to roll again. Right-click either or use its adjacent arrow to select a roll mode.

Order is descending total. Ties follow entry order. The turn advances through Fighting and Downed combatants, wrapping to the next round. Unknown, Stunned and Defeated entries skip turns.

## Visibility and AP

Every new combatant starts Unknown. Its Firestore document can be read only by the current DM. Choosing another status reveals it. Hiding or removing the current combatant clears the turn marker if applicable.

Click a combatant's name to open its sheet below the tracker. Linked sheets use the existing character's access and automatic saving. Instances copy the source sheet into the battle, with independent bars, spells, inventory and statuses. Quick Character creates a battle-only sheet from the entered name, AC, armor type, armor, HP, AP maxima, six main attributes (default 10) and initiative bonus. The current DM can edit both types of battle-only sheets. Instance names increment even after an older instance is removed.

Open the gear in Action → Visibility to set Action Points, Armor, HP, AC and Armor Type individually. The DM always sees these fields. Default follows linked-sheet read access and is DM-only for temporary sheets. Hidden is DM-only and Revealed is public for visible rows. Each field lives in a separately protected document. A hidden value displays as ? with a placeholder meter. Tracker settings leave independent access to the source character unchanged.

The DM can click HP or Armor to subtract (-5), add (+5) or set (5). The dialog previews the result. Values can go below zero or above the maximum. AC uses the same notation and stores the difference as a named status expiring after one battle. Removing a status removes all of its effects. The original AC formula and gear stay intact. Linked changes require sheet edit access.

## Battle chat

The sidebar shows the 60 latest results, newest first. Initiative, Toolbox rolls, Play actions and macro rolls inside the tracker send short results independently of Discord. Results rolled while Unknown stay DM-only even after revealing a row. Public rolls remain in history after hiding or removing a combatant. No manual HP, AC or AP changes are broadcast. Deleting the battle clears both histories.

The Armor / HP column reads HP and Armor bars and the AC and Armor Type attributes. Armor Type codes 0–4 represent No armor, Light, Medium, Heavy and Encumbered. The Toolbox rolls an attribute or skill for the selected readable sheet, with normal, advantage or disadvantage and an extra modifier. Main attribute checks use the calculated modifier. Active flat status roll modifiers are included.

## Ending turns and battles

Next Turn applies the saved sheet’s End Turn rules to the selected character, or to the acting character when no sheet is selected. Start Turn only starts the encounter. Resource bars follow their configured reset trigger. Standard AP bars on older sheets without resource settings refill to their maximum at End Turn.

Remove applies End Battle to that character. Delete battle applies it to all remaining combatants before removing the battle. A linked character is updated only if the DM already has permission to edit it. The tracker reports read-only or unavailable sheets. A deletion interrupted by a connection error can be resumed from the battle.

## Viewers and DM transfer

Signed-in viewers appear while the page is sending presence updates. Closed or disconnected tabs expire after about 55 seconds. Select a present viewer and confirm to transfer control. Firestore checks current presence and switches the hidden data and write privileges to the new DM.

Deploy the updated Firestore rules and site build together. A battle’s current DM opening it migrates old combatants to the protected per-field layout. Players see those rows after migration. When the DM can still read the source of an old instance, the migration copies that sheet and preserves the instance’s stored AP.

## Resolving messages

Click the action result, choose targets in order and select normal or combo damage. Signed-in players propose targets. The current DM can review, change, reject or apply the proposal. DM-only messages stay private. A DM can attach effects to unrecognized actions with Etki ekle. Persistent action definitions belong in the sheet automation editor. Only targets the DM can edit can be updated. A missing or inaccessible target stops the entire transaction.

An attack must beat AC. A failed attack deals zero against light armor and half against medium or heavy armor. A natural 1 misses and a natural 20 doubles damage. Apply typed resistance before spending armor, then subtract the balance from HP. Healing is capped at maximum HP. Undo removes just the created status ids and reverses the recorded bar changes. The caster keeps the original payment. A message revision prevents duplicate approvals.

## Downed

HP changes never set a battle status. Selecting Downed opens a setup dialog. Confirm starting successes and failures, bonus, DC and mode. When the turn reaches the character, a d20 plus modifiers at or above DC 10 succeeds. A natural 1 adds two failures and a natural 20 adds two successes. Automatic modes grant one result. At three successes or failures rolls stop until the DM changes the counters. Only the DM changes the roster status. Click the counters to adjust them.
