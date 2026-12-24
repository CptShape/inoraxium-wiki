# Inoraxium action blueprints · v1

Mevcut karakterleri taşırken [karakter otomasyonu rehberine](character-automation.md) bak. Rehberdeki makrolar, ekipman zincirleri, savaş başlangıcı ve reroll alanları karakter kaydına aittir. Bu alanları v1 JSON dosyasına ekleme. Rehbere erişemiyorsan aşağıdaki sözleşmeyle sınırlı kal ve ek kurulum gereken mekanikleri açıkça belirt.

## Codex için zorunlu soru-cevap akışı

Bu dosyayı alan yapay zekâ, büyü, eşya veya statü oluşturmadan önce aşağıdaki akışı uygular. Kullanıcının dilinde konuş, verdiği özel adları koru. JSON alan adları ve sabit seçenekler İngilizce kalır.

1. Kullanıcının tarifini, önceki cevaplarını ve varsa karakter dosyasını birlikte oku. Türü ve her bağımsız eylemi belirle. Hazırlama, kullanma ve ikinci bir kullanım modu ayrı kararlar gerektiriyorsa ayrı ayrı ele al.
2. Aşağıdaki ilgili bilgileri kontrol et. **Eksik, çelişkili veya belirsiz bir zorunlu bilgi varsa yalnızca soruları yaz ve cevap bekle.** Bu aşamada dosya, taslak JSON, örnek çıktı veya yer tutucu üretme. Açıkça verilen bilgileri tekrar sorma.
3. Her turda en fazla üç kısa, numaralı soru sor. Ortak maliyet ve kuralları aynı anda sor, farklı eylemleri adlarıyla belirt. Önce sonraki soruları belirleyecek kararları sor. Kısmi cevap gelirse bilinenleri koru ve kalan sorularla devam et. Kullanıcı önceki kararını değiştirirse ona bağlı maliyet, koşul ve etkileri yeniden kontrol et.
4. Kullanıcının “yok”, “0 AP”, “sınırsız”, “okulsuz” veya “seviyesiz” gibi açık cevaplarını kabul et. Cevapsız kalan alanı ücretsiz, sıfır, sınırsız ya da örnekteki değer olarak yorumlama. Kullanıcı açıkça “sen belirle” derse yalnızca devrettiği kararlar için tutarlı değerler seç. Öneri istemişse seçeneği sun ve kararını bekle.
5. Kullanıcıdan teknik ID, JSON anahtarı veya içe aktarıcının üreteceği kimlikleri isteme. Örneğin “Mutagen barından 1 harca” yeterlidir. Karakterde eşleşme yoksa veya birden fazlaysa seçim içe aktarım sırasında yapılır. “1 Mutagen harca” ifadesinde tür belirsizse bar mı, eşya mı, nitelik mi olduğunu sor.
6. Desteklenmeyen bir mekanik varsa hangi kısmın elle yürütüleceğini açıkla ve kısmi uygulama için onay al. Onaylanmamış bir mekaniği atlama. Gerekli tüm kararlar netse ek onay istemeden uygun biçimde tek bir geçerli UTF-8 JSON nesnesi üret. Son yanıtta yalnızca JSON kullan, kod çiti, yorum, açıklama veya çalıştırılabilir kod ekleme.

### Üretimden önce kesinleşmesi gereken bilgiler

Bu liste yapay zekânın bilgi toplama kuralıdır. Aşağıdaki teknik sözleşmede isteğe bağlı görünen alanlar da burada belirtilmişse sorulmalıdır.

| Kapsam | Kesinleşmesi gerekenler |
| --- | --- |
| Tüm türler | Tür, ad, ne yaptığı, kime uygulandığı ve hangi olayla devreye girdiği. Tarifteki etkiden anlaşılabilen açıklamayı ve eylem adını kendin yazabilirsin. |
| Büyü | Büyü okulu (`school`), seviye (`level`), ayrı kullanım biçimleri ve her birinin aşağıdaki eylem bilgileri. Seviye metindir, örneğin `"2"`. Kullanıcı okulsuz veya seviyesiz derse ilgili alanı boş metin olarak yaz. Cantrip veya sıfır seviye açıkça söylendiyse o bilgiyi koru. |
| Eşya | Başlangıç adedi, kullanılabilir mi yoksa takıldığında pasif mi olduğu, kullanımda kendi stokundan kaç adet eksildiği veya tekrar kullanılabildiği, varsa diğer maliyetler ve etkiler. Kendi stokuna `$self` ile bağlan. Pasif ekipman için v1 sınırını açıkla. |
| Her etkin eylem | Harcanan AP miktarı, diğer kaynakların türü, adı ve miktarı, ek kullanım koşulları, sonuçlar ve kullanım sınırı. Sınır varsa kaç kullanım olduğu, hangi olayda yenilendiği ve sınırın eylemler arasında paylaşılıp paylaşılmadığı. Sınırsız kullanımda yenilenme sorma. Ortak havuz gerekiyorsa paylaşılan bar seçeneğini öner ve onay al. |
| Koşullar ve kaynaklar | Her eşik için hedef, karşılaştırma ve değer. Harcama, geri kazanım ve geçici değişikliği ayır. “En az 2 AP olmalı” tek başına harcama belirtmez. “2 AP harcar” zaten yeterlilik kontrolü içerir. Açıkça ücretsizse AP maliyeti satırını çıkar. |
| Her statü | Adı, hedefi, süresi ve süre birimi. Bir eyleme bağlıysa hangi eylemin uyguladığı. Hangi nitelikleri ne kadar artırdığı veya azalttığı, varsa yalnızca açıklama taşıdığı. Tekrar uygulandığında etkilerin birikip birikmeyeceğini veya sürenin yenilenip yenilenmeyeceğini netleştir. Bağımsız statüde başlangıçta aktif olup olmadığını ve süresi dolunca silinmesini mi yoksa devre dışı kalmasını mı istediklerini de sor. |

Pasif bir statüye AP, okul veya büyü seviyesi sorma. Eylemle uygulanan statünün maliyetini ilgili eylemde bir kez tanımla. V1 her uygulamada ayrı, aktif bir statü yaratır ve normal süre sonunda siler. Kullanıcı süre yenileme, özel bitiş davranışı istiyorsa bunu otomatikmiş gibi gösterme. Başka hedefler için battleEvent kullan. Özel süreler elle takip edilir.

### Örnek konuşma

**Kullanıcı** — “Gece Görüşü diye bir büyü yap. Üç tur boyunca kendime +2 Perception versin.”

**Yapay zekâ ilk turda yalnızca şunları sorar**

1. Gece Görüşü hangi büyü okuluna ait ve kaçıncı seviye?
2. Kullanırken kaç AP harcanıyor? Başka bir maliyet veya ön koşul var mı?
3. Kullanım sınırsız mı? Sınırlıysa kaç kez kullanılabiliyor ve ne zaman yenileniyor?

**Kullanıcı** — “Divination, 2. seviye. 1 AP, başka şart yok. Long rest başına iki kez.”

**Yapay zekâ** — “Gece Görüşü etkisi sürerken tekrar kullanılırsa ikinci +2 bonusu da biriksin mi, yoksa sadece süre mi yenilensin?”

Kullanıcı birikmeyi seçerse JSON üret. Süre yenilemeyi seçerse v1'in sınırını açıkla ve nasıl ilerleyeceğini sor. Örnekteki yanıtları başka büyüler için varsayılan olarak kullanma.

### Doğru içe aktarma biçimini seç

- **Büyü ve kullanılabilir eşya** için aşağıdaki v1 sözleşmesini kullan. Bağlı statüleri eylemin `statuses` dizisine yerleştir. Bu dosyalar **Play → Import JSON** üzerinden açılır.
- **Tek başına statü** için **Statuses → Add Status → Clipboard** yolunun kabul ettiği yerel karakter kaydını üret. Üst düzey alanlar `schema` değeri `inoraxium-character-entry`, sayısal `version` değeri 1, `kind` değeri `status` ve `entry` nesnesidir. `entry` içinde `name`, `description`, `active` (boolean), `duration` ve `maxDuration` (sayıyı metin olarak yaz), `durationType`, `durationEndBehavior` (`delete` veya `deactivate`) ve `effects` dizisini kullan. Nitelik değişikliği örneği `{"effectType":"attribute","targetId":"","targetLabel":"Perception","useTargetPicker":true,"value":"2","active":true}`. Kullanıcı ilgili niteliği içe aktarırken seçer. Yalnızca açıklama taşıyan statüde `effects` boş dizidir.
- Son kontrolde her eylemin maliyetlerini, tüm statüleri, kullanım ve yenilenme kurallarını cevaplarla karşılaştır. Sıfır maliyet için sıfır miktarlı satır, sınırsız kullanım için `uses: 0` üretme. Geçerli biçimde ifade edilemeyen bir karar varsa soru-cevap aşamasına dön.

## Example

```json
{
  "version": 1,
  "type": "spell",
  "name": "Mutagen Surge",
  "description": "Prime a dose, then metabolize it.",
  "school": "Alchemy",
  "level": "2",
  "actions": [
    {
      "name": "Prime",
      "description": "Consume one vial and two action points.",
      "conditions": [{"kind":"bar","name":"AP","operator":">=","amount":2}],
      "costs": [
        {"kind":"bar","name":"AP","amount":2},
        {"kind":"item","name":"Vial","amount":1}
      ],
      "gains": [{"kind":"bar","name":"Mutagen","amount":1}]
    },
    {
      "name": "Metabolize",
      "uses": 2,
      "recharge": "long-rest",
      "costs": [{"kind":"bar","name":"Mutagen","amount":1}],
      "statuses": [{
        "name":"Heightened senses","duration":3,"unit":"round",
        "description":"Gain two Perception for three turns.",
        "modifiers":[{"kind":"attribute","name":"Perception","amount":2}]
      }]
    }
  ]
}
```

## Self-consuming item example

```json
{
  "version": 1,
  "type": "item",
  "name": "Stamina tonic",
  "quantity": 2,
  "actions": [{
    "name": "Drink",
    "costs": [{"kind":"item","name":"$self","amount":1}],
    "gains": [{"kind":"bar","name":"AP","amount":1}]
  }]
}
```

## Contract

- Root requires version 1, type spell or item, name and 1–32 actions. Optional description. Spell-only fields school and level are strings. Item-only quantity is a positive integer (default 1). An item enters Inventory in the category selected in Add Item, or Unimportant when imported from Play. Add Spell imports into the selected category. Imports from Play enter Uncategorised. Every import creates a new entry.
- Split independently activated modes into separate actions. Each requires name. Optional description, previewText, uses, recharge, extraTargetAP, extraTargetAPType, conditions, costs, gains, statuses, battleEvent. Unknown keys fail validation. Each array can contain up to 32 entries. Name length 1–120, description up to 4000 characters. Whole numbers only, absolute maximum 1000000. File text limit 150000 characters.
- Omit uses for unlimited activations. Positive uses initializes remaining and maximum. Optional recharge needs uses and accepts custom (manual default), round, battle, short-rest or long-rest. The chosen event restores the full action allowance. Existing limited spell uses also decrease once per activation. Each action owns a separate counter.
- Use previewText for a short effect label (up to 120 characters) when the effect is described in prose. Keep costs, dice ranges and dynamic healing percentages out of the label. The card calculates these from the configured rules and macros. previewText is display-only.
- For one cast with multiple targets, ask for the initial Combat AP cost and AP for each extra target. Put the initial cost in costs and the positive integer surcharge in extraTargetAP. By default it increases the Combat AP bar cost. If extra targets consume Reaction AP, set extraTargetAPType to "reaction". The player chooses how many Reaction AP to spend. Zero gives one target. Keep the base Combat AP cost separate and do not add a fixed Reaction AP cost unless it also applies to the first target. The sheet asks for the count when casting and spends the combined amount once. Include targeting instructions in the description. Use battleEvent for DM-approved target effects in Live Battle Tracker.
- The sheet saves combat mode with the character. Outside combat Play ignores Combat, Movement and Reaction AP bar costs and conditions. Uses, inventory, other costs and gains still apply.
- Resource rules require kind (bar, attribute, item), name and amount. Each condition also requires operator from >=, >, =, !=, <, <=. Conditions are AND and read the effective sheet before payment. A threshold alone spends nothing. Use costs for actual payment. List each cost even when the same value also appears in conditions. Never repeat costs in native manual effects.
- Costs and gains take positive integers. Combined costs must be affordable before gains. Bars use current points. A normal bar respects its maximum. Resource bars follow the sheet reset trigger. Items match inventory entries by name and spend quantity. To consume the newly imported item, use the reserved item name `$self`. It resolves to that exact new item even if another stack has the same name. Every action needs an actual cost, gain, status, battleEvent or limited use.
- Attribute names span main, secondary, skills, other and resistance fields. Numeric costs change the stored base. Use conditions to check effective stats including equipment and active effects. Formula-driven fields can be checked but cannot be overwritten by spending or restoration. For a temporary buff use statuses instead of gains.
- Status entries require name, positive duration and unit (round, minute, battle, short-rest, long-rest, custom). Optional description, tags (array of strings) and modifiers. Each modifier requires kind attribute, name and signed whole amount. A cast creates a fresh active status on this character. Repeated casts stack separate instances. The existing sheet combines modifiers with sum or highest/lowest rules. Status expiration removes the instance. End Turn advances one round and 0.2 minutes. End Battle advances battle durations. Rests advance matching timers and deactivate round effects. Custom timers are manual.
- Action costs, gains and new statuses commit together in the sheet draft. Changes persist automatically. Check the sync indicator before leaving. Insufficient resources, a depleted use counter, an inactive source status or a missing binding stop activation before payment. A missing, deleted or duplicated name must be mapped explicitly. Open the pencil for a binding change later.
- Native macro dice rolls, scripts, local variables, equipment effects, battle targeting, enemy damage, saving throws, conditional branches, random costs, multi-character changes and Discord messages have separate controls. Only battleEvent can describe deferred target operations in v1. Never treat free text as an instruction that the engine executes. Describe manual steps explicitly and ask for approval before omitting mechanics that require them. A manual macro roll alone spends nothing. Legacy action cost text is a label.

## How native sheet systems interact

Include damage, healing, saving throw type and DC, target selection, duration and conditional outcomes in the action description whenever the author supplied them. The Cast result displays that description for the DM and can send it to Discord. On an automated native action, the existing attached macros are calculated when the action is used. A target-relative calculation can report a percentage without changing the target's HP. In the native editor, the player can also run a macro independently. Keep effects that require the DM to decide a target or resolve a saving throw in the instructions.

1. A character owns the attribute lists, bars, spell book, inventory items and equipment, active statuses, folders and scripts. The player can reorder and group entries. Each spell, item or status can have multiple actions. Action usage belongs to the action. Spells can also have an independent shared pool. Resolve a human name to a stable character-local identifier before changing a value.
2. Native formulas use `@id` for a global attribute, `@id_mod` for a main modifier, `@id_current` for bar points and `@id_max` for a normal bar's limit. Resource bars expose `@id_reset`. Their configured turn-end, battle-end, short-rest or long-rest event restores the reset value. The sheet recalculates derived values, including skill proficiency and linked main attributes. Formula text belongs in the native editor. A blueprint amount must be an integer.
3. Native local variables belong to the entry. A variable evaluates a formula, a resource stores a rechargeable value, and an input prompts at roll time when referenced. `@@bonus` resolves the entry's local bonus. For example a manually configured roll can use `2d6 + @str_mod + @@bonus`. A roll may share its result with Discord according to player settings. A roll is independent of activation.
4. Active status attribute effects and their active action modifiers contribute while the status is active. Equipment and general-item passives require equipped state. Native spell action attribute effects can already be continuous. Never duplicate an existing passive as an activation. Native actions also offer manual bar and item updates, target picking and applying status templates. A blueprint creates independent timed statuses on activation. It cannot directly attach itself to another character or choose an enemy.
5. Scripts evaluate sheet conditions and may create linked statuses or adjust bars on configured events. Ending a turn reduces round timers, advances minutes by 0.2, replenishes round uses and resets turn-end bars. A short rest advances 60 minutes and one short-rest step. A long rest uses the entered minutes, advances two short-rest steps and one long-rest step, and restores both types of uses. End Battle advances battle timers, restores battle uses and resets battle-end bars. Existing scripts can react to these changes. Keep the same payment in exactly one system.
6. Battle Settings, external macros and shared libraries keep their own schemas. This contract targets the Characters sheet's Play panel. Treat other applications as manual unless they explicitly consume v1 automation.
- In Characters open the sheet, choose Play → Import JSON and open a file or paste its contents. Review bindings, import and check the sync indicator. For an existing action, choose Edit → Formüller to edit native rolls or Edit → Otomasyon to enable automation. Spells, Inventory, Talent and Statuses also expose the editor. Switching back to manual mode removes only that action's automation after saving.

## Live Battle Tracker · battleEvent

For every status, assign tags for the conditions it actually applies. The DM can block a matching status or override immunity when resolving a target. Use status.grantsImmunity (for example, `"resistance_acid"`) to grant temporary immunity in a battle event. See [status immunity](character-automation.md#statü-bağışıklığı) for matching and tests.

Put an optional battleEvent array on the action. Each group prompts for a separate set of targets. Omit limit for multiple targets or set it to 1 for a single target. Separate groups cannot share targets. The DM confirms one transaction. For each target the combo array replaces effects when selected. Costs, gains and statuses on the action affect the caster once. Keep target statuses inside battleEvent only.

```json
{
  "version": 1,
  "type": "spell",
  "name": "Echo",
  "actions": [{
    "name": "Cast",
    "battleEvent": [
      {"label":"Dostlar","effects":[{"kind":"healPercent","amount":15}]},
      {"label":"Düşmanlar","effects":[
        {"kind":"damage","type":"Sound","amount":240},
        {"kind":"status","save":{"stat":"wis","dc":15},"status":{"name":"Shaken","rounds":2,"modifiers":{"ac":-2},"rollModifier":-1}}
      ]}
    ]
  }]
}
```

Operations are damage, heal, healPercent, armorPercent, currentHpDamage, armor (delta), setArmor, restoreArmor, drainMovement, gainMovement, bleed and status. All numeric fields are whole numbers. Use status.name with optional description, tags, rounds (omit for one battle except specialized mechanics), rollModifier and modifiers keyed by the target's exact attribute ids. Save stat uses str, dex, con, int, wis or cha. Save succeeds above dc. Optional half applies half damage on success. Use onHit for a secondary effect requiring the preceding attack to land. Use up to 12 groups with 1–40 operations per branch. For dynamic amounts, assign sheet macros and wire them in the action editor after import. See the [automation guide](character-automation.md) for specialized mechanics, targetRolls status rules and Spell Shield. Runtime results, attackDice, attackMode, attackId, attackResults and shield decisions are generated by the application. Do not invent those fields in a new blueprint or treat descriptive tags alone as executable mechanics.
