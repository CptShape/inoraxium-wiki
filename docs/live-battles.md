# Live Battle Tracker

Open Tools → Battle Tracker. A Google sign-in is required to create a live battle and to appear in its viewer list. Public battles can be viewed without signing in. The current DM edits the roster, advances turns, and rolls initiative. The original on-device tracker remains available through Local tracker.

## Linking a character

Signed-in players use **Add my character**. DMs use **Add Character**. Only owners and explicit controllers can link a character or use it as an instance source. Viewing a public or shared sheet, being the battle DM or having site administration privileges alone does not qualify. Quick Character and numbered instances remain DM tools.

Linking authorizes the current DM to read the full original sheet and persist gameplay edits, including AP, HP, statuses, chat effects and embedded sheet actions. Other players retain their existing access. This permission follows the DM role until removal, revocation or battle deletion. It cannot change ownership, sharing, public visibility or delete the character. The battle does not grant permanent controller rights.

For an existing row from before enrollment, select the character again and click **Bağlantıyı onayla**. This preserves initiative, visibility and turn order. Use **DM iznini geri al** in the same dialog to withdraw the grant without removing the row. This leaves independently held rights and the last tracker snapshot intact.

Firestore checks enrollment against the current owner and controllers. The per-DM battleGrants document only points to the battle used for authorization. It grants nothing without an active matching row, enrollment timestamp and DM role. Reopen the relevant battle if the same DM links the same sheet in multiple battles and subsequently removes it from one.

## Initiative and turns

`1d20 + @wis_mod + @initiative`

A normal click uses the sheet's active roll modifiers and saved battle-start bonuses, including advantage. If an equipped item requires a choice before combat, the tracker opens the same setup as Play. The transaction applies the Reaction AP and reroll pool once. Later rolls reuse the choices. The explicit roll modes override automatic advantage. A read-only linked sheet must have its combat choices set by its owner.

The Initiative skill includes its calculated proficiency bonus and item bonuses. Advantage keeps the greater of two d20s. Disadvantage keeps the lesser. Click the die or the visible result to roll again. Right-click either or use its adjacent arrow to select a roll mode.

Order is descending total. Ties follow entry order. The turn advances through Fighting and Downed combatants, wrapping to the next round. Unknown, Stunned and Defeated entries skip turns.

## Visibility and AP

Every new combatant starts Unknown. It appears only in the DM's roster. Owners and controllers can check their own link directly. Choosing another status reveals it. Hiding or removing the current combatant clears the turn marker if applicable.

Click a combatant's name to open its sheet below the tracker. Linked sheets use automatic saving, including edits made under the current DM's battle permission. Instances copy the source sheet into the battle, with independent bars, spells, inventory and statuses. Quick Character creates a battle-only sheet from the entered name, AC, armor type, armor, HP, AP maxima, six main attributes (default 10) and initiative bonus. The current DM can edit both types of battle-only sheets. Instance names increment even after an older instance is removed.

Open the gear in Action → Visibility to set Action Points, Armor, HP, AC and Armor Type individually. The DM always sees these fields. Default follows linked-sheet read access and is DM-only for temporary sheets. Hidden is DM-only and Revealed is public for visible rows. Each field lives in a separately protected document. A hidden value displays as ? with a placeholder meter. Tracker settings leave independent access to the source character unchanged.

The DM can click HP or Armor to subtract (-5), add (+5) or set (5). The dialog previews the result. Values can go below zero or above the maximum. AC uses the same notation and stores the difference as a named status expiring after one battle. Removing a status removes all of its effects. The original AC formula and gear stay intact. Linked changes require sheet edit access.

## Perspective and history

Select a name to inspect that combatant’s perspective. A yellow circle means Neutral. The DM or the selected character’s owner or controller can choose green Ally or red Enemy. Relationships are directional and scoped to this battle. They are annotations, not permission checks. Visible active statuses with recognized names appear as icons below the name.

**Savaş geçmişi** lists the latest 100 DM operations. It covers HP, armor, AC, AP, initiative, turn progression, statuses, DM relationship and visibility changes, DM edits in the embedded sheet, and applied chat effects. A chat reversal uses the same receipt as the message. Other undo operations compare touched fields with their saved values in a transaction, so undo newer changes to those fields first. Encounter membership, deletion, permission changes, Discord messages and DM transfers are outside undo. Independent player sheet edits use Version History. History is DM-only and is removed with the battle.

## Battle chat

The sidebar shows the 60 latest results, newest first. Initiative, Toolbox rolls, Play actions and macro rolls inside the tracker send short results independently of Discord. Results rolled while Unknown stay DM-only even after revealing a row. Public rolls remain in history after hiding or removing a combatant. Routine direct HP, AC and AP adjustments do not create chat entries. A negative HP or Armor adjustment may generate a Divert event for a protected target. Deleting the battle clears both histories.

Right-click a spell message to read its current source card, including spell school, level, description, selected mode, costs and macros. Sheet read permission and DM enrollment rules apply. The card is read-only and left-click remains the target resolution action. Informational spells such as Detect Tainted post a usage entry without target selection.

The Armor / HP column reads HP and Armor bars and the AC and Armor Type attributes. Armor Type codes 0–4 represent No armor, Light, Medium, Heavy and Encumbered. The Toolbox rolls an attribute or skill for the selected readable sheet, with normal, advantage or disadvantage and an extra modifier. Main attribute checks use the calculated modifier. Active flat status roll modifiers are included.

## Ending turns and battles

Next Turn always applies the saved sheet’s End Turn rules to the acting character. Inspecting another sheet or changing perspective has no effect on turn progression. Start Turn only starts the encounter. Resource bars follow their configured reset trigger. Standard AP bars on older sheets without resource settings refill to their maximum at End Turn.

Remove applies End Battle to that character. Delete battle applies it to all remaining combatants before removing the battle. This uses the enrollment or the DM’s independent sheet permissions before removing each row. The tracker reports read-only or unavailable sheets. A deletion interrupted by a connection error can be resumed from the battle.

## Viewers and DM transfer

Signed-in viewers appear while the page is sending presence updates. Closed or disconnected tabs expire after about 55 seconds. Select a present viewer and confirm to transfer control. Firestore checks current presence and switches the hidden data and write privileges to the new DM.

Deploy the updated Firestore rules and site build together. A battle’s current DM opening it migrates old combatants to the protected per-field layout. Players see those rows after migration. When the DM can still read the source of an old instance, the migration copies that sheet and preserves the instance’s stored AP.

## Resolving messages

Click the action result, choose targets in order and select normal or combo damage. A signed-in player with a visible character they enrolled can apply, undo or reroll public messages from chat. Spectators can propose targets for DM review. The player queues a specific operation and message revision. The current DM’s open tracker processes the queue automatically. If offline, it resumes when the DM returns. The player never receives a sheet grant. Private choices such as a hidden inventory and decisions involving immunity can still require DM input. DM-only messages stay private. A DM can attach effects to unrecognized actions with Etki ekle. Persistent action definitions belong in the sheet automation editor. Only targets the DM can edit can be updated. A missing or inaccessible target stops the entire transaction.

Target-based attack rules are configured on an active attacker status under Tags → Statüler → Hedef etiketine göre saldırı. Rules can match character tags, active status tags or armor type. Target selection previews the applicable rule. The DM client resolves advantage, disadvantage and flat bonuses against current data, stores the additional die in the DM receipt, and displays the final attack in chat. Opposing modes cancel to the first original d20. Undo removes applied effects and the resolved display. Reapplying the same message reuses its additional die. Hidden target details follow sheet access.

An attack must beat AC. A failed attack deals zero against light armor and half against medium or heavy armor. A natural 1 misses and a natural 20 doubles damage. Apply typed resistance before spending armor, then subtract the balance from HP. Healing is capped at maximum HP. Undo removes just the created status ids and reverses the recorded bar changes. The caster keeps the original payment. A message revision prevents duplicate approvals.

## Statü otomasyonu

Character Rules → Statüler üzerinden DM, statü kimliğine göre tekrar uygulama, kategori, hasar anı ve tur sayacını seçer. Independent ayrı örnekler oluşturur. Refresh yeni değerler ve süreyle değiştirir. Extend aynı birimdeki süreleri toplar ve mevcut etkiyi korur. Unique etkin örnek varken yenisini engeller. Eski Strongest kayıtları okunur. Bağlı ekipman, konsantrasyon ve özel kaynağa ait takip kayıtlarının kendi yaşam döngüsü vardır.

- Kanama varsayılan olarak hedefin Turn Start aşamasında vurur. Tur birimli süre Turn End aşamasında bir azalır. Round Start ve Round End tüm inisiyatif sırası içindir. Ekstra tur yeni raund başlatmaz. Tek başına sheet'te End Turn bir kişinin tam turunu ilerletir.
- Hasar statünün taşıyıcısına verilir. On Hit isabet eden saldırganı, On Damage Taken ve On Heal etkilenen karakteri, On Cast büyüyü kullananı izler. On Expire yalnızca süresi dolan, On Dispel yalnızca arındırılan veya büyüsü kaldırılan örneğe aittir. Tetiklenme hasarı yeni bir hasar zinciri başlatmaz.
- HP'nin sıfıra düşmesi ölümü kanıtlamaz. On Death için Defeated geçişi, On Kill için kaynağı belli olan onaylı öldürme gerekir. Elle yapılan mutlak HP düzeltmesi bir saldırı sayılmaz.
- Dispel koruması, minimum seviye ve Cleanse izinleri yeni uygulamada kaydedilir. I.E.C. mevcut 1–3. seviye büyü sınırını korur. Kaynağı gizli sonuçlar gizli kalır. Chat sonuçlarıyla ilgilenen işlemler aynı Firestore işleminde yazılır.

## Downed

HP changes never set a battle status. Selecting Downed opens a setup dialog. Confirm starting successes and failures, bonus, DC and mode. When the turn reaches the character, a d20 plus modifiers at or above DC 10 succeeds. A natural 1 adds two failures and a natural 20 adds two successes. Automatic modes grant one result. At three successes or failures rolls stop until the DM changes the counters. Only the DM changes the roster status. Click the counters to adjust them.

## Linked effects

Resolve battle effects in the current DM client. Source links contain the encounter, row and creation time. Spell Shield is a per-target choice inside the existing picker. Players may keep or spend a visible shield. When private details need review, the DM confirms the current status ID. Spending cancels every operation for that target only. Keeping applies the spell without consuming the shield. An out-of-date decision must never consume a newer shield. Shield and the caster’s named tracking status last until Long Rest. Spending removes both linked statuses when present. A successful new placement replaces the previous linked protection in the same encounter. Both appear in conditional effects and the general status list. Commit all touched sheets and derived results together, with reads before writes. Reverse an applied Divert before undoing the original hit.

Protection splits damage after the attack check and before typed resistance. Odd points remain with the protected target. Redirected damage cannot create another Divert. For a protected character, a negative manual HP or armor adjustment offers the same split as untyped damage. Absolute corrections and healing never split. Turn damage also produces a Divert message.

Start-of-turn saves run during Next Turn. A failed transformation save skips the incoming turn, runs its end-of-turn effects, and advances again. Visit each row at most once per advance. Resolve map-only conditions under the selected character’s chat. The OBS map has no automatic position feed.

Run the linked transaction test with the local Firestore emulator on port 8087 and BATTLE_TEST_EMULATOR=1 using `npx vitest run tests/linked-combat.test.ts`. Keep private character exports outside source control.
