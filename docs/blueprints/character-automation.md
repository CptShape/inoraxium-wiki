# Characters ve Play otomasyonu

**Karakter yetkileri.** Yönetici tarafından atanan `userPermissions/{uid}.role = "dm"` tüm karakterleri ve Homebrew kayıtlarını görüntüleme, düzenleme, devretme ve silme yetkisi verir. Karakterlerde `canManageAllCharacters` veya `useCharacterManager` kullan. Tek bir savaşın veya kampanyanın DM rolü bu yetkiyi vermez. Hesap ve genel galeri yönetimi için `isAdmin` kontrolünü koru. Karakterlerin sahiplik veya paylaşım listelerini rol atamak için değiştirme.

**Karakter listesi.** Global category alanı karakterin ortak `category` değerini değiştirir. Kişisel klasörler bağımsızdır. Yönetici ve global karakter DM’i tüm kayıtları, sahip ve kontrol yetkilisi kendi kayıtlarını sınıflandırır. Sistem DM’i yalnızca atandığı sistemde kategori değiştirebilir. Bu hak özel sheet içeriğini açmaz. `characterCategories/{characterId}` yalnızca `systemId`, `name` ve `category` alanlarını taşır. Sistemli karakter oluşturma, yeniden adlandırma, kategori değişikliği ve silme işlemlerinde bu kaydı aynı atomik yazmada güncelle. Kategorisiz kayıtta sheet alanını kaldır ve liste kaydında null kullan.

Bu rehber, bir karakterin kurallarını oynanabilir aksiyonlara dönüştürmek ve eski statüleri taşımak için kullanılır. Julius Vane (NEW) örneklerindeki katsayılar, okullar ve süreler o karakterin oyun kurallarıdır. Başka karaktere yöntemi taşı, değerleri kendi kaynağından doğrula.

Mevcut dört otomasyonu gözden geçirmek için [karakter test ve devir rehberini](character-qa.md) kullan. Battle Tracker davranışı için [savaş rehberi](../live-battles.md) geçerlidir.

## 1. Önce kapsamı belirle

1. Kaynak ile düzenlenecek hedefi ad, belge kimliği ve sahiplik üzerinden doğrula. Orijinal ile Copy farklı kayıtlardır. Yalnızca yetki verilen hedefi değiştir.
2. Büyü kitabı, ekipman, genel eşyalar, aktif ve pasif statüler, bağlı efektler, yerel değişkenler, makrolar, scriptler ve barları birlikte oku. Açıklamayı eski otomasyonla karşılaştır. Aynı kimlik yeni bir büyü için kullanılmış olabilir. Eklenen, kaldırılan, değişen ve hedefe özgü kayıtları ayrı listele.
3. Her mekanik için tetikleyici, oyuncu seçimi, koşul, ödeme, formülün sahibi, sonuç, süre, yenilenme ve DM adımını çıkar. Eldeki açık kararları koru. STAT ile MOD, parantez, eşitlik, yuvarlama, birikme veya iki kez çalışan zarlar belirsizse yalnızca eksik kararı sor.
4. Yeni karakter için [karakter sözleşmesini](character-blueprints.md), Play → Manage → Import JSON için [aksiyon sözleşmesini](action-blueprints.md) izle. İçe aktarımdan sonra bağları ve otomatik kayıt göstergesini kontrol et. Mevcut aksiyonu Play → Actions → ••• → Edit ile düzenleyerek kimliğini, Combo ve favori bağlarını koru.

### Play’de aksiyon görünürlüğü ve Attack filtresi

- Düzenleyicinin kart ayrıntılarını kapatması (`entry.hidden`) Play veya Combo listesinden aksiyon silmez. Gizli klasörler ve salt okunur erişimin görünürlük sınırları korunur.
- `src/lib/actionKind.ts` Attack aramasında hasar, saldırı zarı, kanama, tur hasarı ve seçenekleri inceler. Örneğin Control kategorili bir hasar büyüsü iki filtrede de bulunur. Bu eşleşmeyi isabet, kritik veya silah kullanım koşullarına bağlama. Yeni hasar türlerini ana eylem, seçenek ve alternatif hedef sonuçlarında test et.

### Play’de aksiyon düzenleme

- **Formüller** seçili modun zarlarını ve hesaplanabilen sonuç aralıklarını gösterir. Ortak bir formülü yalnızca bir mühimmat veya mod için değiştirmek istiyorsan önce “Bu seçenek için ayrı formüller kullan” seçeneğini aç. Yerel değişkenler aynı kaynağın tüm aksiyonlarında ortaktır.
- **Genel** kart ve sonuç metinlerini içerir. **Kullanım** altında aksiyonun kendi haklarını ve varsa büyünün ortak haklarını ayrı düzenle. Maliyet metni kaynak harcamaz. Harcamayı **Otomasyon** altında bağla.
- **Hedefler** altında isabet, hasar ve DC için ilgili zarı seç. **Seçenekler** içinde moda özel hedefler ve ek maliyetler tanımlanabilir. Bağlı bir zarı silmeden önce ilgili hedef efektini başka zara veya sabit değere geçir.
- **Kaydet** tüm bölümlerdeki değişiklikleri birlikte uygular. Vazgeç veya Escape taslağı kapatır. Manuel aksiyonun formülünü değiştirmek için otomasyonu etkinleştirmek gerekmez.

| Gereksinim | Uygulama yeri |
|---|---|
| Karakter şablonu ve puanlar | Karakter blueprint’i |
| Koşul, sabit ödeme ve kazanım, kullanım sayısı, süreli statü, hedef sayısı, kısa önizleme | Aksiyon v1 ve kaynak bağlama ekranı |
| Formül, girdi, zar dalı, ekipman zinciri, enstrüman, savaş soruları | Karakter modelindeki ilgili alanlar ve bunları çalıştıran sheet kodu |
| Rakibin kurtarması, hedef HP değişimi, isabet, kill doğrulama | Live Battle Tracker içinde battleEvent ve yetkili çözüm işlemi. Karakter ekranı tek başına hedefleri değiştirmez |

V1 ayrıştırıcısı izin verilen alanları denetler. Aşağıdaki karakter modeli parçalarını Import JSON dosyasına yapıştırma. V1 içindeki `type: "item"` seçilen kategoride bir `inventory` kaydı oluşturur. Play üzerinden içe aktarımda varsayılan kategori Unimportant olur. Yeni bir kural mevcut alanlara sığmıyorsa eksik adımı açıkça belirt. Kod değişikliği yapılacaksa veri tipi, yürütme, önizleme, kopyalama, kaydetme ve testleri birlikte güncelle.

### Sistem hasarı

Character Rules → Hasar, her sistemin `damage_per_ap`, `base_damage` ve `final_damage` kurallarını yönetir. Varsayılanlar 5, `max(0, @ap * @per_ap - @effect)` ve `@base * (1 + 2 * @level_mod + @stat_mod)`. Sonuç sıfırla sınırlanır ve aşağı yuvarlanır.

- `rules.rarityMultipliers` varsayılanları Common 1, Uncommon 1,6, Rare 3, Epic 5, Legendary 8 ve Mythic 10. Mythic için mevcut `mythical` anahtarını kullan. `@per_ap` kaynak çarpanını içerir. Bu nedenle `@recommended` kullanan formüllere ikinci çarpan ekleme. Sabit özel tabanlar, rarity kapsamı dışındaki Unique, kaynaksız statüler ve talent hasarları kendi bütçesini korur.
- Aksiyonu hazırlarken kaynak kaydı geçir. Silah atışında yalnız silahın rarity değeri kullanılır. Mühimmat veya enstrüman çarpanını tekrar ekleme. Gecikmeli ve pasif etkilerde kaynak büyünün veya eşyanın rarity değerini kullan.
- Spells → Properties veya Play → Edit → Formüller içinden büyünün rarity değerini seç. Otomatik modda Cantrip, bilinmeyen seviye ve seviye 1 Common, 2 Uncommon, 3 Rare, 4 Epic, 5 Legendary, 6 ve üstü Mythic olur. Elle seçilen değer seviyeden bağımsızdır. Aksiyon v1 sözleşmesi değişmez.

- Kaydedilmiş karakter modelinde hasar makrosuna veya sabit hedef etkisine `damage: {stat: 'dex'}` ekle. Önerilen tabanı izlemek için `base` alanını boş bırak. Özel taban için örneğin `base: '@recommended / 4'` kullan. Eski istemciler için saklanan formül, güncel hesap için kaynak değildir. Bu alanlar V1 Import JSON sözleşmesini değiştirmez.
- Normal Combat ve Reaction AP maliyetini seçeneklerle topla. AP muafiyeti hasarı azaltmaz. AP maliyeti olmayan tetikler varsayılan 1 AP karşılığıdır. Özel `ap` bütçeyi, `effect` ek etkilere ayrılan puanı belirler. Gerçek harcama otomasyondan gelir.
- `damage.stat: 'movement_ap'` seçilirse `@stat_mod` yerine o kullanım için girilen tam sayı geçer. İsabet zarı kendi statını korur. Mevcut `spend.bar: 'bar_map'` alanını yeniden kullan, başka bir değişken harcama varsa ayrı girdi al. Sabit MAP maliyetlerini ayır. Savaşta MAP'i bir kez düş, savaş dışında AP muafiyetini koru. Manuel zarlar kaynak harcamaz.
- Epic AA Velocis Spear / Attack için taban sistem önerisidir. Level MOD 3 ve 9 MAP ile kapalı kartta 350–800 görünür. 4 MAP seçilince 550 hasar hesaplanır. Savaştaki sonraki saldırı için 5 MAP ile aralık 350–600 olur.
- İsabet, DC, iyileştirme ve kaynak maliyeti ayrı tutulur. Tek bir saldırının anlık ve dönemsel hasarını bütçeye böl. Tur başına miktarı uygulama anında hesaplayıp statüde sakla. Aktarılan, yansıtılan veya önceki darbeye oranlanan miktarlara seviye çarpanını tekrar uygulama.
- Özel tetiklerde `damageEffects` veya pasif büyüde `passiveDamage` kullan. Play dışında da aynı sistem ve karakter bağlamını geçir. Kaynağın ve hedefin farklı olduğu koşulları, kurallar değiştikten sonraki sonucu, geri almayı ve test modunu dene.

### Spells ve eski kayıtlar

- Main görünür klasörlerin tümünü gösterir. Passive ve Special sanal sekmelerdir. Bir Poxmaster büyüsü aynı zamanda Passive olabilir. Klasör bağlantısını koru. Kilit için `locked` ve `lockReason` kullan. Klasör ismi veya kartın kapanması kullanım engeli değildir.
- Add Spell ekranı boş kayıt, kopya, karakter dışa aktarımı ve aksiyon v1 kabul eder. Aktarımda yeni kimlik ver. Mevcut büyüyü güncellerken büyü ve aksiyon kimliklerini koru. Mevcut karaktere ait sayaçları, yerel değerleri ve aktif durumları diğer sheet'ten kopyalama.
- Magic School, Play'deki Bard ve takip aksiyonlarını etkiler. Character Rules içindeki okullar öneri listesidir. Cantrip sıfırdır. Bilinmeyen seviyeyi Unknown bırak. Properties altında menzil, hasar türü, süre ve hedef açıklaması kartta görünür. Hedeflere uygulanan gerçek sonuçları ortak aksiyon editöründe ayarla. Ortak ve aksiyon başına haklar ayrıdır.
- Özel büyü davranışlarının sabit kimlikleri `spellBook.ts` içinde bulunur. Yeni özel mekanikleri eklerken ilk kullanım, yeniden adlandırma, kopya ve savaş sohbetinden tekrar zar atmayı sınayın. `dmPrompt` savaş sohbetinde görünür.
- Automation içindeki pasif kaynak işlemi karakterin kendi barını değiştirir. Durum etiketi veya bar eşiği, onay ve ortak kullanım hakkı tanımlanabilir. Eşik olayı yalnızca yukarıdan aşağıya geçişte çalışır. Tetikleyici zincirleme yeni olay üretmez. Daha karmaşık özel kuralları ilgili yürütme koduna ekle. `spellBook.test.ts` ve `spellBook.emulator.test.ts` örneklerine bak.
- Tracker hedef seçiminde kullanılabilir Reaction büyüsü varsa Play ekranından tepkiyi çalıştır veya Atla seç. Bekleyen büyü sohbetten yeniden açılır. Stat Exchange, hedefin otomatik kurtarması öncesinde DM'e sorulur. Aynı işlem yeniden denenince seçim ve zarlar korunur.

### Inventory ve eski kayıtlar

Karakterde yeni eşya için `inventory` kullan. `generalItems` eski kayıt, paylaşım ve geri yükleme uyumluluğu için okunur. `unifiedInventory` kimlikleri koruyarak Combo, favori ve bağlı kaynak türlerini taşır. Envanter alt klasörleri için `destination` ve `pathOf` kullan. Dizi sırasına göre kategori seçme.

Slotlar Character Rules → Ekipman ekranında sistem başına düzenlenir. Kapasite yalnızca uyarıdır. Gerekli ekipman için aksiyonun `requiresGearId` alanını ilgili karakterdeki eşyanın kimliğine bağla. Kullanımda stok harcayan eşyalarda açıkça belirtilen maliyet, eşyanın `consumable` varsayılanının yerini alır. İncelemede `actionHealth` ile kaynak bağlarını, `executeAction` ile geçerli ve yetersiz stok durumlarını kontrol et.

`economy.gold` nakit bakiyedir. Yeni hesap ve yatırımlar `economy.accounts` içinde tutulur. Eski hesap eşyalarına `accountKind` verildiğinde Economy aynı eşyanın miktarını gösterir. Bu tutarları tekrar nakde ekleme.

## 2. Kararları oyuncunun önüne doğru zamanda getir

- Aynı kullanımın miktarını Cast öncesinde sor. Ek hedef için ikinci aksiyon açma. Bağımsız bir tetikleyici daha sonra oluşuyorsa ayrı aksiyon uygundur. Örneğin Vos Can Magicae alanı oluşturma ve alandaki sonraki hasar farklı olaylardır. Sonraki tetikte `isSpellCast: false` kullanarak tekrar büyü zinciri başlatmayı önle.
- Kartta kısa etki, koşul ve maliyet görülsün. `previewText` yalnızca sabit bilgi verir. Formül ve barlardan hesaplanan değerleri metne sabitleme. Seçim değişince hedef sayısı, toplam maliyet ve hedef başına sonuç aynı anda güncellensin. `1d20 * 100` için 100–2000 göster. Önizleme zar atmamalı. Değeri henüz bilinmeyen girdiyi sıfır sayma.
- Yeşil sonuç ile Discord mesajında ilk satır sonucu ve önemli alternatifleri birlikte söylesin. Örneğin “3 hedef · Sonraki saldırı verdiği hasar kadar iyileştirir. Tam HP’de saldırı 2 AP ucuza yapılabilir.” Ayrıntılar, maliyet dökümü ve DM talimatı sonra gelsin. Aynı açıklamayı iki kez ekleme.
- `conditions` uygunluğu denetler. `costs` harcar. Aynı kaynağın bütün maliyetlerini topla. `gains`, kullanım hakkı ve statüleri tek başarılı işlemde uygula. İptal, eksik bağ, yetersiz kaynak veya geçersiz girdi hiçbir şey tüketmemeli. Aynı bedeli script veya manuel efektte tekrar düşme. Eski `cost` metni tek başına ödeme yapmaz.
- Savaş dışında Play, Combat, Reaction ve Movement AP bar koşulları ile harcamalarını kaldırır. Stok, kullanım hakkı, AP dışı maliyetler ve kazanımlar geçerlidir. Yalnız savaşta kullanılabilen yeteneklerin ayrı koşulunu koru.
- Kaynakları tür ve karaktere ait kimlikle bağla. Aynı adlı iki bar varsa kullanıcı seçimi gerekir. Kendini tüketen eşyalarda v1 sözleşmesindeki `$self` bağını kullan. Aktarılan kopyanın orijinal stoğu eksiltmediğini doğrula.

## 3. Büyü örnekleri ve beklenen sonuçlar

Formüller eylemin çalıştığı karakterin bağlamını kullanır. `@cha_mod` karakterin etkin CHA MOD değeri, `@@bonus` o kaydın yerel değişkenidir. Yalnızca hedef sayısı seçmek başka bir sheet üzerinde değişiklik yapmaz.

| Örnek | Kurulum ve kabul testi |
|---|---|
| Heal | 2 Combat AP, `extraTargetAP: 1`. Makro `30 + 2 * @cha_mod`, `resultFormat: 'percent'`. CHA MOD 12 ve üç hedefte savaşta toplam 4 AP, her hedef maksimum HP’sinin %54’ünü geri kazanır. |
| Encouriging Speech | 2 Combat AP, `extraTargetAP: 1`, `extraTargetAPType: 'reaction'`. Seçilen 0 veya 2 Reaction AP sırasıyla 1 veya 3 hedef verir. İlk hedef için ayrıca Reaction ödeme. Tam HP alternatifini ilk satırda göster. |
| Vos Can Magicae | İlk kullanım 3 Combat AP. Alan tetiklemesi ücretsiz. Alan sahibi üzerindeki işaretli hasar makrosu hem elle hem otomatik uygulama için kullanılır. Epic için varsayılan bütçe 3 × 25 − 5 = 70 Base DMG. |
| Magical Melodies | Her modda `1d20 + @cha_mod` sonucunu WIS DC olarak bildir. Rakip DC’yi geçmeli. Eşitlik başarısızdır. |
| Revân-ı Hayranân | `rollResolution` ile tek zardan bir dal seç. Artan üst sınırları ve son sınırsız dalı dene. Aynı `curse.key` ile gelen −1 cezaları tek statüde birikir. Reroll eski dalı geri alır. |
| Tritone | Kalıcı Si, Re ve Fa modlarını 0 hakla başlat. Her Cast üç tur geçerli birer hak, Resonant Casting ikişer hak verir. Sırayla Si → Re → Fa kullanıldığında kombo hasarını seç. Yalnız itme AC’den bağımsızdır. |
| Sing the Pain Away | Koruma statüsünü hedefe uygula. Divert sohbet kaydı hasarla birlikte doğar. Koruyucu ücretsiz üstlenir, başkasına aktarırsa koruyucudan 1 Reaction AP düşer. |

## 4. Ekipman ve bağlı statüler

Her sheet, Consumable altında Potions klasörüyle açılır. Mevcut klasörler ve alt klasörler korunur. Bu ağacın inventory kayıtları Play ve Combo ekranlarında Item olarak sınıflandırılır. Stok ve aksiyon referansları inventory kimliğini korur, Hemorrphology reçeteleri de aynı şekilde görünür. Kuşanıldığı sürece geçerli zırh ve stat bonuslarını eşyanın pasif efektlerinde tut. Oyuncunun başlattığı eylemi eşyanın `actions` dizisine koy. Eski bir statüyü taşırken hem kaynaktaki statü efektini hem `linkedStatusSourceId` ve `linkedStatusSourceEffectId` ile bağlı mevcut örneği incele. Sadece kanıtlanmış eşleşmeyi kaldır. Kalan kullanım hakkı ve sayaçları aktar. İlişkisiz aynı adlı bir statüyü silme. Eski kaynak kalırsa yeniden kuşanma statüyü geri getirebilir.

### Arşe Bıçağı

Aynı ekipmandaki `category: 'Attack'` aksiyonları Play’de tek kartta, ayrı düğmelerle gösterilir. Normal saldırı 2 Combat AP ve DEX ile kesme hasarı verir. Performative Fighter 1 Combat AP ve CHA ile ses hasarı verir. İsabette DM bağlı mesajda DC 10 sonucunu seçer. Başarısızlık 1 tur Silence uygular.

İkinci eylemde `requiresSpellSchool: 'Bard'` kullan. `followUpReady` çalışma zamanı bilgisidir. Başarılı Bard Cast sonrasında tek hak açılır. Araya başka bir sıradan başarılı eylem girdiğinde, tur veya savaş modu değiştiğinde ya da eşya çıkarıldığında hakkı kontrol et. Başarısız deneme hakkı tüketmemeli. Sonraki Bard Cast ikinci bir hak biriktirmemeli.

### Crystal Violin

Kuşanma bonusu +2 CHA MOD pasif kalır. Aynı eşyanın aşağıdaki `instrumentAction` değerleri bir kartta gruplanır. Her birinin kendi `automation` alanı vardır. Alanları yalnızca bu özel davranışlar gerektiğinde kullan.

| Değer | Çalışma biçimi |
|---|---|
| `resonance` | 1 Combat AP ile `resonanceReady` açılır. Sonraki uygun Bard büyüsü bedel ve kullanım hakkını bir kez öder, iki bağımsız zar grubu üretir. Sabit etkiler ×2 gösterilir. Seviye 5, `isSpellCast: false` ve `rollResolution` hariçtir. Tritone için her notaya iki ayrı süre ekle. Birikmeyen bağlı efektleri iki kez oluşturma. |
| `countermelody` | Savaşta 0 Reaction AP, 1/1 kullanım, `1d20 + max(@int_mod, @wis_mod, @cha_mod)`. `replenishOnNatural20: true` savaşta doğal 20 ile yeniler. Bonustan sonra toplamın 20 olması yeterli değildir. |
| `bonus-damage` | Kuşanılmış ve stokta bulunan enstrüman, Bard hasarına otomatik %50 ek ses hasarı verir. 455 taban hasar 227 ses ile 682 olur. Küsuratı aşağı yuvarla. Fa kombo 1885 Psychic ve 942 Ses içerir. İki direnci ayrı uygula, tam sayı sonuçlarını topla, sonra zırh ve HP düş. Performative Fighter isabetinde Silence DC 10 kontrolü DM’de kalır. Harici hasar için hesaplayıcıyı kullan. Otomatik hesaplanan sonuca tekrar ekleme. |

Bard büyüsünde hasar makrosunu `bardDamage: true` ile işaretle. Sistem ayrıca Bard okulunda Damage veya Hasar ile başlayan makro adlarını tanır. Tritone notaları kalıcı büyü modlarıdır. Eski statü kaynaklı notaları taşırken de işareti açıkça koru. Saldırı zarı, iyileştirme ve DC makrolarına hasar işareti koyma.

## 5. Savaş başlangıcı ve reroll

Soruları stokta bulunan, kuşanılmış ekipmanın `battleStart` dizisine yaz. Her soruya eşya içinde benzersiz ve kalıcı bir kimlik ver. Aşağıdaki parça karakter modelindeki diziye örnektir. Sayı sorusu başka bir eşyanın nasıl kurulabileceğini gösterir.

```ts
import type { StartQuestion } from '../../src/lib/battleStart'

const tunic: StartQuestion[] = [{
  id: 'mithral', kind: 'choice', label: 'Savaş nerede ve ne zaman başlıyor?',
  options: [
    { label: 'Akşam veya gece, dışarıda', bonus: { advantage: true, reaction: 2, perKill: 1 } },
    { label: 'Gündüz veya kapalı alanda', bonus: { initiative: 2, reaction: 1 } }
  ]
}]

const ring: StartQuestion[] = [{
  id: 'charges', kind: 'number', label: 'Kaç yük etkin?', max: 3,
  perUnit: { rerolls: 1 }
}]
```

- Soru yoksa savaş düğmesi doğrudan çalışır. Sorular varsa tek pencerede toplanır. Eksik seçim ve aralık dışı değerle başlatma. Vazgeç veya Escape durumunda zar ve kaynak değişmemeli.
- Sayısal cevap 0 ile `max` arasında tam sayıdır. `perUnit` cevaba göre çarpılır. Örnekteki yük sayısı otomatik stok tüketmez. Bonuslar toplanır, avantaj bir kez uygulanır. Gerekli WIS MOD ile Reaction AP barını kontrol et. Bar için `bar_rap` veya Reaction AP adı kullanılır.
- Onayda Initiative normalde `1d20 + @wis_mod`, avantajda `2d20kh1 + @wis_mod` ile atılır. Sabit Initiative bonusu ve etkin zar değiştiricileri ayrıca eklenir. Reaction başlangıçta artar. Savaştan çıkışta başlangıç öncesi miktarın üstündeki fazlalık kaldırılır. Harcanmış puan geri verilmez. End Battle ayrıca savaş sürelerini ve yenilenmeleri işler.
- `rerolls` genel haktır. `battleResources` seçimler, Initiative ve savaşa özel sayaçları saklar. Kullanılabilir geçici hak `max(0, initial + kills * perKill - spent)` kadardır. Kill elle eklenir. Geri alma harcanmış hakkı geçersiz kılamaz. Harcanacak kaynağı kullanıcıya seçtir. Savaş bitince genel hakları koru. Otomatik kayıt tamamlanınca sayfayı yenileyip sayaçları doğrula.
- Reroll son zar grubunu aynı girdilerle yeniler. AP, stok ve kullanımlar tekrar düşmez. Önceki zarın lanet veya doğal 20 yenilemesi geri alınır. Yeni sonuç rapor ve geçmişte eskisinin yerini alır. Sabit hesapta, hak yokken veya geçersizleşmiş eski sonuçta yeni zar atılmamalı. Ekipman veya statüler sonradan değiştiyse eski anlık görüntüyle bu düzenlemeleri ezme.
- Tek başına açılan sheet’te son zar oturuma özeldir. Battle Chat, yeni zar kayıtlarında saklanan replay bilgisiyle sayfa yenilense de çalışır. Discord’a daha önce gönderilen mesaj kalır. Yeni paylaşım Reroll olarak işaretlenir. Başka karakterlere elle uygulanmış hasar veya iyileştirmeyi DM düzeltir.

## 6. Kartlar, direnç ve canlı kayıt

- Bir büyünün modlarını aynı büyü kaydının `actions` dizisine koy. Play bunları tek kartta ayrı bölümler olarak gösterir. Magical Melodies dört bölüm, Sing the Pain Away tek bölüm, Vos Can Magicae ile alan hasarı iki bölümdür. Ortak ilk satırı izleyen satırlar varsa ortak kural bir kez gösterilir. Her modun açıklaması tek başına Discord’da da anlaşılmalı.
- `resistances` içinde doğrudan değer veya o kimliği hedefleyen etkin nitelik efektinde `immune` ya da `immunity` kullan. Büyük küçük harf fark etmez. Etkin bağışıklık diğer yüzdeleri geçersiz kılar. Formüller 100 görür, oyuncu IMMUNE görür. Sayısal 100 ise yüzde olarak kalır. Eski yüksek değerleri yalnız açıklama açıkça bağışıklık tanımlıyorsa dönüştür. Kaynak şablonunu ve bağlı statüyü birlikte kontrol et.
- Play’de bir dirence tıklayıp gelen hasarı gir. Sonuç `max(0, hasar × (100 − direnç) / 100)` olur ve HP değişmez. 100 hasar için %50, −%25 ve bağışıklık sırasıyla 50, 125 ve 0 verir.
- Sheet’teki değişiklikler otomatik kaydolur. Play ve Battle Tracker aynı düzenleyiciyi kullanır. Bağlı karakter için karakter belgesi, geçici savaş kopyası için yalnız karşılaşmadaki kopya güncellenir. Konuk verileri cihazda kalır. Kaydetme hatasında göstergeyi ve tekrar deneme seçeneğini kontrol et.
- [useLiveSheet](../../src/lib/useLiveSheet.ts) formun ilk dolumunu yerel düzenlemeden ayırır. [sheetEdit](../../src/lib/sheetEdit.ts) değişen alanları güncel kayıtla birleştirir. Yeni bir alan eklerken `hydrate` ve `draft` eşlemesini birlikte yap. Dizi öğelerine kalıcı kimlik ver. İki kullanıcı aynı alt alanı değiştirirse son yazım geçerli olur. Farklı barlarda eşzamanlı değişikliği ve salt okunur izleyiciyi emülatörde dene.

### Combo listeleri

- Play → Actions → Combo altında **Yeni combo** ile bir liste oluştur. Aksiyon aramasından her tıklamada bir adım eklenir. Kartlardaki **••• → Add to Combo** seçeneği de tek bir modu mevcut veya yeni listeye ekler. Düzenle görünümünde adımları tutamaçla sürükle veya oklarla taşı. Arama, liste adını ve içerdiği aksiyonların güncel isimlerini tarar.
- Önizleme seçili mod ve miktarları geçici bir kopyada sırayla hesaplar. Engellenen adımlar kopyanın kaynaklarını tüketmez. Zar, hedef ve DM kararları sonraki adımları değiştirebilir. **Start Combo** ile sıradaki adıma odaklan. Yalnızca başarılı kullanım adımı tamamlar. **Skip Step** atlar. **Reset Progress** ilerleme işaretlerini temizler, önceki harcamalar korunur.
- Combo bir kullanım planıdır. Listeyi açmak, aramak ve sıralamak hiçbir aksiyonu çalıştırmaz. Her adım kendi Cast veya Use düğmesiyle normal maliyet, gereksinim, hedef seçimi, zar ve rapor akışını kullanır. Zinciri otomatik yürütme.
- `CharacterData.combos` içinde her adımın benzersiz bir `id` değeri ve `source`, `entryId`, `actionId` bağları bulunur. Aynı aksiyona birden çok adım bağlanabilir. Aksiyon tanımını ve kullanım sayacını kopyalama. Sonuç kutusunu ilgili adımın kimliğiyle eşleştir. Silinmiş veya gizlenmiş hedefi çalıştırma. Karakter kopyalanırken bağları [actionCombos.ts](../../src/lib/actionCombos.ts) ile yeni kimliklere taşı.
- Örnek testte Calming Melody → Heal → Happy Melody → Calming Melody sırasını kaydet. Tek bir melodiyi kullanınca yalnız o adımda sonuç görünmeli ve AP bir kez düşmeli. Combo silinince kaynak büyüler korunmalı.

## 7. Değişikliği doğrula ve taşı

1. Yerel veride veya izin verilen kopyada çalış. Gerçek webhook’u testte engelle. Belge yedeğini, erişim bilgilerini, ekran görüntülerini ve gerçek oyuncu verilerini repoya ekleme.
2. Önizleme, uygula ve rapor aynı kurala dayanmalı. Savaş içi ve dışı, sıfır ve yetersiz kaynak, son kullanım, iptal, aynı adlı iki kaynak, ekipmanı çıkarıp takma ve otomatik kayıt → yeniden yükleme senaryolarını dene. Mobilde ilk aksiyona erişimi ve sonuç kutusunu kontrol et.
3. Doğal 20 → düşük zar ve düşük zar → doğal 20 yönlerini dene. Reroll sonrasında yalnızca yeni dal kalmalı. Kill, genel hak, geçici hak, Initiative, tur ve savaş sonu kontrollerini birlikte çalıştır.
4. Kod yayını gerekiyorsa yetkili yayın akışında yeni sürümü doğruladıktan sonra canlı veriyi taşı. Güncel kaydı tekrar oku. Yalnızca hedef alanları yaz. Firestore doğrudan güncellemesinde son okumanın `updateTime` önkoşulunu kullan. Çakışmada tekrar oku ve farkı yeniden değerlendir. Dizilerde diğer kayıtların sırası, kimliği, klasörü ve kullanımları korunmalı.
5. Yazılan belgeyi geri oku ve beklenen sonuçla karşılaştır. Taşıma ikinci kez çalıştığında yeni kopyalar veya ek harcama üretmemeli. Kullanıcıya değişen karakteri, elle kalan adımları ve test sınırlarını bildir.

### Kod ve test haritası

| Sorumluluk | Dosya |
|---|---|
| Karakter modeli ve yerel alanlar | [character.ts](../../src/types/character.ts) |
| V1 ayrıştırma, bağlar, ödeme ve takip hakları | [actionBlueprint.ts](../../src/lib/actionBlueprint.ts) |
| Formül aralıkları ve kart özetleri | [actionPreview.ts](../../src/lib/actionPreview.ts), [CharacterDesk.tsx](../../src/components/CharacterDesk.tsx) |
| Girdi, Cast, tekrar, kaydetme ve Discord | [Characters.tsx](../../src/components/Characters.tsx) |
| Savaş planı ve sayaçlar | [battleStart.ts](../../src/lib/battleStart.ts), [BattleStartDialog.tsx](../../src/components/BattleStartDialog.tsx) |
| Zaman ve yenilenme | [characterTime.ts](../../src/lib/characterTime.ts) |
| Etiketler, bastırma, zar ve eşikler | [combatRules.ts](../../src/lib/combatRules.ts), [CombatTags.tsx](../../src/components/CombatTags.tsx) |
| Hedefe bağlı saldırı kuralları ve zar yüzleri | [targetRolls.ts](../../src/lib/targetRolls.ts), [battleEventSchema.ts](../../src/lib/battleEventSchema.ts) |
| Hedef seçimi, kalkan kararı ve zar önizlemesi | [BattleResolution.tsx](../../src/components/BattleResolution.tsx) |
| Hedef çözümü, bağlantılar, geri alma ve tur | [battleEvents.ts](../../src/lib/battleEvents.ts), [battleEncounterStore.ts](../../src/lib/battleEncounterStore.ts) |
| Koşullu etkiler ve sohbet | [BattleTracker.tsx](../../src/components/BattleTracker.tsx), [BattlePanels.tsx](../../src/components/BattlePanels.tsx) |

Repo kökünde çalıştır.

```sh
npx vitest run src/lib/actionBlueprint.test.ts src/lib/actionPreview.test.ts src/lib/battleStart.test.ts src/lib/sheetEdit.test.ts src/lib/actionCombos.test.ts
npx playwright test --config playwright.demo-game.config.ts character-desk.spec.ts character-roster.spec.ts
npm run build
```

Küçük düzeltmelerde önce değişen mekanizmanın ilgili testi, ardından TypeScript kontrolü (`npx tsc --noEmit`) yeterlidir. Paylaşılan hedef çözümü, erişim, seri hale getirme veya tur davranışında ilgili entegrasyon ve tarayıcı senaryolarını ekle. Üretim kodu yayını öncesinde derlemeyi doğrula. Aynı değişiklik için geçtiği bilinen geniş testleri tekrar çalıştırma.

Battle Tracker ve çoklu ekran testleri için `demo-tracked-battles` Firestore emülatörü 127.0.0.1 üzerinde 8087 portunda çalışırken `BATTLE_TEST_EMULATOR=1` ile aynı Playwright yapılandırmasında `live-battle.spec.ts` çalıştır.

[Tarayıcı testleri](../../tests/demo-game/character-desk.spec.ts) aksiyon sözleşmesindeki ilk iki JSON örneğini kullanır. Sözleşmeyi güncellerken bu örneklerin sırasını ve çalışabilirliğini koru.

## Live Battle Tracker işlemleri

- [Aksiyon sözleşmesindeki](action-blueprints.md) battleEvent gruplarını veya Edit → Hedefler → Battle Tracker → Hedef etkileri alanını kullan. Normal iyileştirme, Attack, Damage ve Damage+ makroları otomatik tanınır. Özel tanım otomatik eşlemenin yerine geçer. Karakter kaydında amountRoll, attackRoll ve dcRoll sıfırdan başlayan makro dizinleridir. İçe aktarma şablonunda sabit değerler kullan. Bir etkiyi hem karaktere uygulanan statuses listesine hem hedef listesine yanlışlıkla ekleme.
- Hedef statüleri veri taşır. Başka karaktere kod, script veya makro göndermeyin. AC değişimi için hedefin ac kimliğini doğrula. Süreli etkilerin turunu, aynı kişiye iki kez uygulanmasını ve hasardan sonra geri almayı test et.
- Statü, ekipman ve genel eşyada deathSave nesnesi bonus, initialSuccess, initialFail ve mode alanlarını destekler. mode normal, adv, disadv, success veya fail olabilir. Başlangıç değerleri yalnızca Downed geçişinde kullanılır. Sürekli bonuslar ve modlar her turda aktif kaynaklardan yeniden hesaplanır. Örneğin bir otomatik başlangıç başarısı için {"deathSave":{"initialSuccess":1}} kullan. Otomatik başarı modu her tur başarı verir. Statü editöründe Death Save bölümünden değiştirilebilir.
- [Savaşa karakter bağlama](../live-battles.md#linking-a-character) işlemini karakter sahibi veya kontrol yetkilisi başlatır. Aktif DM bağlanan orijinal sheet’i düzenler. Bu işlem için controlUserIds ya da görünürlük değiştirme. Eski satırlarda oyuncu Add my character üzerinden Bağlantıyı onayla seçeneğini kullanır. DM devri, izin iptali, sohbetten etki uygulama ve geri alma işlemlerini ayrı hesaplarla özel bir karakter üzerinde test et.

## Play araçları ve değişken kaynaklar

- Play her kaynağı, filtreleme sonrası tek bir aksiyon kalsa da kendi başlığıyla gösterir. Başlıkta kaynak adı, satırda aksiyon adı yer alır.
- **Ready** filtresi ve aksiyon satırı aynı `inspectPlay` sonucunu kullanır. Oyuncu bir mod seçmediyse kullanılabilen ilk seçenek görünür. Elle seçilen modda kaynak eksikse başka bir ödeme yöntemine otomatik geçilmez. Kaynağın güncel değerini düzenlemek için Resources bölümünde ilgili bara tıkla.
- **Test Mode** ardışık Play ve Combo kullanımlarını karakterin geçici kopyasında işler. Bir hedef grubunu tek test hedefine uygular. **Next turn** test turunu ilerletir. **Reset test** canlı değerlerden yeni bir kopya alır. Play'den çıkınca deneme biter. Test aksiyonları kayıt, Discord, Battle Chat ve gerçek reroll havuzunu değiştirmez. Üst menüdeki gerçek zaman kontrolleri canlı kalır.
- **Last Action** aktörün kullanımını ve Battle Chat üzerinden hedefe uygulama durumunu gösterir. Başarısız gönderimi açık savaşta aynı işlem kimliğiyle yeniden gönder. Bu işlem zarı, kaynak harcamasını veya hedefe uygulamayı tekrarlamaz.
- **Sheet Health Check** sabit bağları, seçenekleri, zar referanslarını, kullanımları ve combo adımlarını denetler. Bu kontrol açıklamadaki oyun kuralının doğru yorumlandığını garanti etmez. **Modifier Breakdown** etkin değeri temel formül ve kaynak katkılarıyla karşılaştırır.
- Yıldız tek bir aksiyon modunun anahtarını favoriteActions içine yazar. Quick Actions sırası savaşta `playLayouts.combat`, savaş dışında `playLayouts.peace` içinde tutulur. Düzen yoksa favoriler kullanılır. Kopyada aksiyonları, combo kısayollarını ve seçeneklerdeki envanter kimliklerini yeniden bağla.
- **Version History** karakterin oyun alanlarını değişiklik öncesinde saklar. Düzenleme yetkisi olanlar son 30 sunucu kaydını görebilir. Konukta tarayıcı depolaması elverdiği ölçüde son 10 sürüm kullanılır. Geçmişten yükleme normal otomatik kaydı tetikler. Görünürlük, sahiplik ve galeri değişmez. Geçici savaş karakterlerinde DM savaş geçmişini kullanır.
- Aşağıdaki alanlar doğrudan CharacterAction modeline aittir. Import JSON v1 bağımsız, sınırlı bir şemadır. Mevcut kayıtları topluca yeniden yorumlama. Açık battleEvent tanımı eski makro adı eşlemesinden önceliklidir.
- options içinde her alternatif label ve gerekirse costs, gains, conditions, macros, description, resultText, battleEvent taşır. Ortak maliyet ana otomasyonda kalır, seçeneğin maliyeti buna eklenir. Sadece seçilen seçeneğin stok ve zarlarını çalıştır. Örneğin aynı mühimmatı hem atış hem modül maliyetine yazma. Üretim stok sıfırken de çalışmalı. Bir silaha özel etkisiz mermi de adıyla raporlanır. alternative alanı DM’e combo yerine oyun kuralındaki adı gösterir. Tek hedefli (limit: 1) ve combo dalı bulunan gruplarda alternativeTargetTag, hedefin karakter etiketine göre alternatif dalı önceden seçer. Etiket yoksa normal dal seçilir. DM iki dalı da manuel seçebilir; manuel seçim korunur. Eski Kanıbozuk ×2 grupları da aynı davranışı destekler.
- spend ile bar, label ve min belirle. Girilen miktar makroda $units olur. gain true ise harcama yerine kazançtır. Kuralda overflow clamp üst sınırda durur, allow taşmaya izin verir. scale percentMax üst sınır yüzdesini, all kaynağın tamamını, halfCombat mevcut Combat AP’nin aşağı yuvarlanmış yarısını kullanır.
- Lumen benzeri haznede equipment.magazine içinde capacity ve loaded haritası vardır. load ve fire aksiyonlarındaki seçenekler aynı kalıcı doseId değerini kullanır. load seçenek masrafı doz başınadır. Ortak AP bir kez düşer. fire sadece o dozun stokunu azaltır. Karma yük, tam kapasite, yanlış doz, yeniden yükleme, Test Mode ve yetersiz kaynak senaryolarını dene.
- Hedefe bağlı yüzdelerde armorPercent maksimum zırha, currentHpDamage güncel HP’ye uygulanır. Chat, Discord ve önizlemede aynı zar sırasını doğrula. Bir yetenek için yeni otomasyon eklerken oyuncu kararı gerektiren kısmı kartta belirt.
- Aynı ekipmanın başka bir aksiyonunu doldurmak için rechargeActionId alanına hedef aksiyonun kimliğini yaz. Hedef doluysa veya bulunamıyorsa malzeme düşmez. Başarılı kullanımda hedef maxUsage değerine döner.
- Geçici hak taşıyan bir büyüde aksiyon kimlikleri kalıcı olsun. Eski geçici statüden taşırken combo ve favori referanslarını düzelt. Kazanılmış süreli hakları kalan süreleriyle birlikte taşı.

### Koşullu savaş etkileri

- Bir DC kontrolü yalnızca sonuç bildirir. Başarısızlıkta hedef seçimini kapatmak için aksiyona requireCheck ekle. DC eşitliği başarılıdır. Hedef kurtarmalarında ise DC aşılmalıdır.
- Infecto Parabellum için mixture ile üç farklı effects metni seçilir. mechanic: infection seçilen bileşenleri infectionEvent ile tek hedefli Battle Chat olayı yapar. Mevcut karışımın üretim hakkı Cast sırasında bir kez ödenir; eski hazırlık statüsü yeni Cast üretmez. upToPercentMax maliyeti maksimumun belirtilen yüzdesini aşağı yuvarlar ve mevcut miktarı aşmaz.
- drainMovement başarısız kurtarmada en fazla 1 MAP aktarır. bleed iki tur başında normal zırh ve HP sırasıyla çalışır. forceHeavy statüsü kaldırılınca önceki zırh tipi döner. Sonraki saldırı tetikleyicileri Play içindeki Attack kategorisi veya Attack/Saldırı zarı olan aksiyonları kullanır.
- Speech HP durumuna göre ödemeyi azaltır veya hedef çözümünde net hasarı saldırana iyileşme olarak döndürür. Aktarım ve hedef etkisi aynı sohbet makbuzuyla geri alınır. Cast ödemesi ve kullanılan hak ayrı işlemdir. Arcane Catcher başarısız olduğunda sohbet kaydını açan kişi depolanan hasarı girer. Asıl büyü uygulanabilir kalır.

## Etiket, koşul ve savaş olayı seçimi

1. Bir koşul aktörün kalıcı bir özelliğiyse karakter etiketini kullan. `Tags` sayfasında varsayılan kapalıdır. Irk veya isimden otomatik Kanıbozuk çıkarımı yapma. Mevcut arama etiketlerini koru. Harita üyeliğini oyuncu ve DM belirler.
2. Süreli etkide kaynağın şablonuna `tags` ekle. Hem `automation.statuses[]` hem `battleEvent[].effects[].status` desteklenir. Örneğin Silence etiketi özel ad taşıyan tüm susturmalarda kullanılabilir. Açıkça boş liste, ada göre otomatik tahmini kapatır. Etiketler sınıflandırma sağlar. Mekanik sonuç için ayrıca bir tüketici gerekir.
3. `disabledBy` bir statünün nitelik bonusunu başka bir aktif statü veya karakter etiketi varken durdurur. Rhythm of Evasion için Silence ve Su altında kullanılır. Durum bittiğinde bonus döner. Vos Can Magicae alanında yalnızca `magical` olarak işaretlenmiş ekipman askıya alınır. Alanı terk eden kişi Koşullu etkilerden çıkar.
4. Olayı sistem gözlemleyebiliyorsa `castMessage` ile tipli etki üret, `applyEffects` ve `battleEncounterStore.resolve` içinde çöz. Aşağıdaki oyuncu yetkisi ve bağlı kayıt kurallarını uygula. AP, hasar türü, kaynak kişi ve sonuçları aynı işlemde geri alınabilir tut. İkinci bir reaction penceresi açma. Harita teması gibi görülemeyen koşulları savaş sohbetinin altındaki Koşullu etkiler listesine açık bir koşul ve tek işlemle ekle.
5. Açıklamada formülü tekrarlamak yeterli olmaz. Birikim, yenileme, tur sonu ve kaldırmayı tasarla. Örneğin `grantNotes`, `note`, `noteTurns` ve `sequence` bir büyünün sabit modlarına hak verir. Süreler hem sheet tur sonunda hem tracker ilerlerken azalır. Başka bir Play aksiyonu zinciri keser.
6. Bar maliyetini Cast öncesi hesapla. Eşik aşağı geçilirse etkilenecek tüm kademeleri tek onayda göster. Vazgeçince zar atılmamalı ve kaynak harcanmamalı. Test Mode ile önce maliyeti ve sonucu, ardından gerçek işlem yerine emülatörde bağlantıları sına.

### Statü bağışıklığı

Her yeni otomasyonda statünün kendi etkisini etiketle. Hedefe giden battleEvent içindeki effects ve combo dallarını, mühimmat seçeneklerini, automation.statuses ve statusEntry şablonlarını birlikte kontrol et. Kaynakta açıkça geçen koşulları kullan. Örneğin zehirli hedefe fazladan hasar veren bir silah kendi başına Poison statüsü uygulamaz. Adından bağımsız bir zehir için `{"kind":"status","status":{"name":"Yeşil sis","tags":["Poison","Debuff"],"rounds":2}}` yeterlidir.

- Etkin resistance satırı veya onu değiştiren aktif efekt immune/immunity değerini taşımalıdır. Sayısal %100 yalnızca hasarı etkiler. Bağışıklık adını veya resistance_ kimliğini etiket ile eşleştir. Fear, Scared ve Korku aynı eşleşmedir. Yeni etiketleri combatRules.traits içinde seçilebilir yap. Bağışıklık veren bir statüde Immune ve Buff kullan, hedefe geçici bağışıklık veren battleEvent statüsünde örneğin `"grantsImmunity":"resistance_acid"` ekle. Süreyi kaynak kurala göre belirle.
- Battle Tracker’da oyuncu hedef önerir. DM uygularken kalkan, isabet ve kurtarma sonrasında gerçekten oluşan her statü için eşleşen bağışıklıkları bir pencerede görür. Engelleme o statünün bütün modifier ve süreli etkilerini atlar. Bağımsız etkiler ayrı kalır. Ayrı ayrı engellenmesi gereken etkileri ayrı statülere böl. Aynı olayda eski statünün yerini alan gelişmiş etki engellenirse eski statüyü koru.
- Kararı işlem dışında al, işlem tekrarında aynı zarları kullan, güncel hedef ve bağışıklığı yeniden doğrula. DM engellediyse nedenini uygulanan mesajda göster, gizli hedefi ifşa etme. Geri alma ve iptali sına. Play ile kendi üzerinde statü oluşturan aksiyonlar ve elle “Apply this status now” aynı soruyu kullanıcıya gösterir. Pasif ekipman bağları ve sürekli script koşulları ayrı çalışır. Mevcut statüler geriye dönük silinmez.
- Regresyon için ekipmanı çıkarıp tak, sayısal 100, açık bağışıklık, manuel istisna, çoklu hedef, başarılmış kurtarma, birden fazla etki ve geri almayı dene. Uygulama ve örnekler için statusImmunity.ts, battleEvents.test.ts ve live-battle.spec.ts dosyalarına bak.

### Hedef etiketine bağlı saldırı

Tags → Statüler altında saldırganın statüsünü aç. Hedef etiketine göre saldırı bölümünde karakter etiketi, aktif statü etiketi veya zırh türü seç. Statü şablonundaki `targetRolls` örneği aşağıdadır. Bu örnek doğrudan karakter statüsü verisidir.

```json
{"targetRolls":[{"tag":"Kanıbozuk","mode":"adv","bonus":0},{"tag":"Undead","mode":"normal","bonus":3},{"tag":"Heavy Armor","mode":"disadv","bonus":0}]}
```

- Tools of Banishment etiketinin varsayılanı yalnızca ilk kuraldır. Boş liste varsayılanı kapatır. Kuralı yeni kullanımlara taşımak için kaynak statü şablonuna ekle.
- Saldırı toplamıyla birlikte d20 yüzlerini orijinal sırada taşı. Aynı saldırının alt etkileri aynı `attackRoll` indeksini kullanır. Saldırı formülünün d20 ve ona eklenen sabit bonuslar şeklinde olması gerekir.
- Önizleme zar atmaz. DM uygularken güncel etiketleri kontrol et. Aynı yöndeki avantajlar birikmez. Karşıtlar birbirini götürür ve ilk d20 kullanılır. Sayısal bonuslar toplanır. Son doğal sonuç AC ve kritik kontrolüne gider.
- Ek d20’yi DM işlem kaydında sakla. Geri almak hedef etkilerini ve sonuç görünümünü geri çeker. Aynı mesaj tekrar uygulandığında aynı ek yüz kullanılır.
- `attackDice` orijinal yüz sırası, `attackMode` adv/disadv/cancelled (normalde boş), `natural` seçilen yüz, `attackId` ortak saldırı kimliğidir. `attackResults` çözülmüş sonuçları sohbet kartında gösterir. Bunlar çalışma zamanı alanlarıdır. Açıkça seçilen Reroll dışında aynı Cast için yeni saldırı zarı üretme. Eski mesajlarda iki yüz yoksa yalnız saklanan doğal yüz kullanılabilir. Hedef önizlemesinde yetkili olunan sheet bilgisini kullan, gizli hedefin etiketini DM ekranında işlem sırasında kontrol et.
- `targetRolls` etkin statüye bağlıdır. Etiketler ve bonuslar DM uygularken canlı veriden hesaplanır. Bir silaha özel kural için uygun etkin statü kaynağı oluştur. Hedefe ait kuralları aynı saldırının her hasar parçasına ayrı zar attırmadan uygula.

### Command Bad-blood · etiket ve manuel istisna

Hedef seçiminde Kanıbozuk doğrudan diz çöker, Kanıbozuk + Kadim Gideon’un WIS toplamına karşı normal WIS dener. Ölümcül hasta etiketi olan diğer hedefler avantajlı WIS dener. Uygun etiketi olmayan hedef etkilenmez, ancak DM her hedef için Ölümcül hasta olarak uygula kutusunu seçebilir. Bu tek olay için bir istisnadır ve karakter etiketini değiştirmez. Selection.commandFatal yalnız aynı Command grubunda seçilen satır kimliklerini taşır. Oyuncu hedef önerir; manuel istisnayı DM belirler. Kalıcı etiketler öncelikli kalır.

### Seçilebilir arındırma · Poxigor Bioknight’s Bless

Cleanse mekaniği her hedef için güncel statü listesini açar. Aktif seviye 1–3 büyü etkileri kaynak spellLevel ile önceden seçilir; büyünün ayrı zehir, lanet ve hastalık temizleme kuralı gereği bu üç etiketteki aktif statüler de varsayılan seçilir. Diğer statüler seçimsizdir. DM her kutuyu ekleyip kaldırabilir, hatta hiçbir statü seçmeden iyileştirmeyi uygulayabilir. Seçili kimlikleri Selection.cleanse içinde hedef bazında taşı. Oyuncu statüleri göremiyorsa yalnız hedef önerebilir, DM seçimleri tamamlar. Uygulanırken güncel kimlikleri doğrula ve yalnızca seçilen statüleri kaldır. Kalkan harcanırsa temizleme ve iyileştirme gerçekleşmez. Undo kaldırılan statüleri geri getirir. Kaynağı bilinmeyen eski statüye adından seviye uydurma. Yeni Cast’le oluşturulan kendi ve hedef statülerine gerçek büyü seviyesini kaydet.

### Infecto Parabellum

[Infection bileşen tablosu](../../src/lib/infection.ts) mevcut on seçenek sırasını kullanır. Üç benzersiz seçim bir hedefte tek işlem olarak çözülür. 20×Level anlık Poison, 10×Level iki tur başı Poison hasarı üretir. Level Cast anında alınır. Decay, heal ve healPercent ile otomatik Play HP kazanımlarını aynı miktarda normal hasara çevirir (zırh önce düşer). Mutlak HP düzeltmeleri masa yönetimi olarak serbesttir. Reduced Movement azami MAP ve tur yenilemesini 2 azaltır. Current MAP yeni maksimumu aşarsa kısılır. Strength Weakness STR zarlarına −1, Blurred Vision menzilli saldırı ve Perception zarlarına −1 uygular. No Darkvision tagged görüş kaynağını geçici bastırır. Pain tur başı CON 11+ olmadığında tur atlatır. Armor Corrosion Cüce metali hariç zırha ×2 vurur, HP taşması normal hasar miktarına göre hesaplanır.

Duvar arkası görüş etki uygulandığında kaynağa hedef adını taşıyan iki turluk takip statüsü ekler, OBS görüşü DM yönetir. Süre belirtilmeyen bileşenler savaş boyu, görüş ve periyodik zehir iki tur. Kalkan harcanırsa hiçbir bileşen uygulanmaz; geri alma hedef ve kaynak statülerini birlikte kaldırır. Üretim hakları toplam ve kalan büyü kullanımında saklanır; 3 maksimum, oyuncu +1 ile gerektiğinde yeniler. Önceden üretilmiş ancak harcanmamış karışımı bir kez ücretsiz uygulanan statü aksiyonuna taşı. Yeni karışımda isabet bekleyen geçici statü oluşturma.

### Bilgi veren büyüler ve sohbetten kart inceleme

Detect Tainted gibi sahne bilgisini DM’nin verdiği büyü tek Cast ve normal AP maliyetiyle kullanım kaydı üretir. Detect Tainted hedef şablonu ve kendine statü ekleyen eski efektler kaldırılır; hedef seçimi/Etki ekle gösterilmez. 10 m, görünmezlik ve Kadim tür istisnaları DM açıklamasına aittir.

Battle Chat’te büyü mesajına sağ tıkla. Büyünün güncel kaynağını mesajın savaş satırı ve başlığı aracılığıyla izinli sheet’ten bul. Read-only kart, büyünün açıklamasını, seviyesini, okulunu, aksiyon maliyetini, makrolarını ve ilgili modu gösterir. Reroll başlığı ve çok modlu büyüler desteklenir. Geçmişteki mesaj kaynak büyü silinmiş/yeniden adlandırılmışsa veya izin yoksa eşleşme bulunamadığını bildir. Açılır pencere Cast işlemi yürütmez. Sol tık mevcut hedef çözümünü sürdürür.

### Hedef başına hasar seçimi · Purifying Scorch

Purifying Scorch (mechanic: scorch) tek Cast ve tek saldırı zarı kullanır. Her seçili hedef için Normal ×1 veya Zehir/hastalık ×3 seçilir. Aktif Poison/Disease statüsü veya Cleansed ile bastırılmamış Zehir taşıyıcı/Hastalık taşıyıcı karakter etiketi ×3 ön seçer; diğer görünür hedefler ×1 ön seçer. Oyuncu veya DM her hedefin seçimini serbestçe değiştirebilir. Selection.scorch dizisinde satır, 1/3 çarpanı ve isteğe bağlı automatic işareti bulunur. Erişilemeyen hedef bilgisi gizli kalır ve seçim elle yapılır. DM oyuncunun önerisini değiştirebilir. Manuel seçim korunur, otomatik seçim canlı görünür veri değişirse güncellenir. İşlemde son seçilen çarpan uygulanır. Hasar çarpanı AC ve direnç kontrolünden önce uygulanır. Chat iki alternatifi, uygulanan çarpanı ve etkilenen hedefin zehir/hastalık etkilerinden ve bunları verme yeteneğinden arınması gerektiğini belirtir. Bilinen zehir/hastalık statülerinin arındırılması korunur. Bir kalkan engellerse o hedefte arınma gerçekleşmez.

### Spell Shield

Gideon’un hedef statüsünde `mechanic: "shield"` ve `Spell Shield` etiketi kullan. Hedefteki kalkan ve büyü sahibindeki `Shield Owner` takibi Long Rest sürelidir. Genel statüler için `folderId: null` yaz. Savaş satırı, oluşturulma zamanı ve savaş kimliğiyle bağlantıyı doğrula. Büyü hedefinde “Yine de uygula” kalkanı korur. “Spell Shield harca” yalnız o hedefteki bütün etkileri engeller. DM onayı öncesi kalkan silinirse ya da değişirse kararı yenile. Başka bir hedefe taşıma ve harcama sırasında iki taraftaki değişiklikleri aynı geri alma kaydına yaz. Kalkan seçimi `Selection.shields` içinde satır, statü kimliği ve keep/spend olarak taşınır. Kalkanı harcamak Cast bedelini iade etmez. Karar hedef bazındadır. Aktif kalkan ve sahibinin takip statüsü Statuses, Active Statuses ve Koşullu etkiler üzerinden görülebilir. Kalkanı gizli hedefte uygularken public sohbet veya sahibin takip statüsünde gizli hedef adını gösterme.

### Ayrton Octappen (NEW) ve Sinomorph

- `action.detailPrompt` kısa metni Cast öncesi ister. Metin, sonuç ve varsa hedef statüsü açıklamasına eklenir. Form, sıvı, gaz ve anı için kullanılır. Formül veya kod olarak çalıştırılmaz.
- Polymorph etkileri ve iksir süreleri için `src/lib/polymorph.ts` kullanılır. İksir stokları Consumable / Potions ağacında kalır. Hemorrphology tarifleri sınırsızdır. Üretim ve Lumen doldurma tarif başına Blood tüketir. Enjeksiyon seçilen dozu tüketir, CON 10+ kurtulur. Hem içme hem enjeksiyonda aynı etki etiketlerini koru. Iron Blood yalnız CON zarını etkiler. Heightened Focus 15 dakika, turda bir 1d4, initiative avantajı ve süre bitiminde bir Exhaustion verir.
- Shota ve Fury Intimacy, kapalı başlayabilen süreli etkilerdir. Age Manipulation formülüne sabit +1 ekleme. `Age Affinity` ve `Form Affinity` etkinse bonuslar canlı hesaplanır. Koşma, temas, form ve harita kararları oyuncuya aittir.
- `bar_ferferi` üç yüzük hakkını normal Reaction'dan ayrı tutar. Yüzüğün kendi harcama eylemi ve Carry the Burden iki ödeme kaynağı sunar. Son yüzük hakkı zırhı 50 × Level artırır. Ring Exhausted normal Reaction'ı da Long Rest'e kadar devre dışı bırakır. Eski local_rap scriptini tekrar ekleme.
- Hasar çözümünün sonunda tek bir `lastHit` kaydında toplam zırh ve HP kaybı saklanır. Elle girilen −X de kaydedilir. Set işlemleri ve +X hasar değildir. Sumatra kaydı tüketir, iki kaybı ayrı geri verir ve toplam kadar iyileştirir. Carry the Burden hedefi 1 HP yapıp kaydı tüketir ve kaybı ikinci kez direnç uygulamadan kaynağa aktarır. Geri alma, daha yeni bir hasar kaydını ezmemelidir.
- Vordigor isabeti AC'yi geçer ve saldırı 18+ gelirse bağlı mesaj çıkar. Klonların tabanı 50/40/30/20/10, ömürleri savaş sonuna kadardır. Kullanıcı el ya da dost seçer. %10 HP ve altında yakın saldırıya +1, projectile saldırıya +2 AC uygulanır.
- Sinomorph ilk kullanımında 2 Combat AP ve seçilen Mutagen miktarı işlenir. `battleEvent[].effects[].status.upkeep` 1 veya 2 olduğunda kaynakta hedef kimliği, savaş katılım damgası ve gerçek statü kimliğine bağlı bir kayıt oluşur. Tekrar için yeni Cast üretme. Next Turn sırasında DM, kaynak oyuncunun kararına göre sürdürülecek etkileri seçer. Önce işlem durur, seçimden sonra güncel kaynak ve hedeflerle yeniden doğrulanır. Pencereyi kapatmak tur ilerletmez. Ödenmeyen bağlar çözülür. Savaş dışındaki sheet tek başına diğer karakterlere bağlı tur ilerletemez.
- Physical/Mental Burden, Enthrall, Fatal Attraction ve Blind Rage için `sinTurn` sahibin INT zarıyla karşılaştırır. Eşitlikte hedef başarısız. Başarı, stun ve emir sayısını karıştırma. Extra Turn sıradaki inisiyatif konumunu saklar ve bonus turdan sonra geri döner. Vanity ve Hunger için henüz uygulanmamış, zar ifadesi bulunan sohbet kayıtları bağlanır. Bağlı sonucu önce geri al. Perfection Projection puanını Koşullu etkilerden sıradaki zar için ayır.
- Eccessive Evolution riskini saat başı elle tetikle. Kalıcı debuff DM'e aittir. En az altı saatlik Long Rest, Mutagen kapasitesinin aşağı yuvarlanmış yarısını düşürür. Aynı uykuya ikinci kez manuel düğmeyi kullanma. Hunger bir sonraki uykunun temizlediği miktarı bir azaltır.
- Yeni otomasyon doğrulamasında `polymorph.test.ts` ve Firestore emülatöründeki `battlePolymorph.emulator.test.ts` dosyalarını çalıştır. Oyuncu istekleri ve gizli sheet erişim kuralları değişmez.

### Regresyon kontrolü

- Happy ve Sad mental d4 etkisini INT, WIS ve CHA ile kontrol et. İkinci aynı etki Friend veya Hopeless olduğunda d4 kalkmalı, avantaj veya dezavantaj kalmalı. Temizlik kararı DM’dedir.
- Forced Therianthropy için ilk CON 12+, sonraki tur başı CON 12+, en az iki hedef bağlıyken sahibinde INT 13+ dene. Son hedef kurtulunca bağlantı kalmamalı. Age Manipulation çocuk veya yaşlıysa WIS hariç beş MOD −3 olur.
- Stat Exchange manuel zar öncesi tahmini aralıkları karşılaştırır. Body Elasticity maksimum uzunlukta 4,5 m için +1, 6 m için +2 verir. Bonus koşullu listeden hazırlanır. Kullanımın başka bir makroda yinelenmediğini kontrol et.
- Infecto Parabellum için üç farklı parça seç. Cast tek üretim hakkı düşürür, chat üzerinden hedefe doğrudan uygula. Anlık zehir, süreli zehir, Decay, MAP, görüş, STR, ağrı, zırh erimesi, kalkan ve geri almayı ayrı sına. Üretim hakkı +1 ile en çok üçe elle yenilenir. Anti-projectile alanında yakalanan mühimmatın tek seçim hakkı vardır.
- Sinomorph alt dallarının sahne kararları ve Eccessive Evolution cezası DM’dedir. Haritada menzil, konum, temas, itme ve alan dışına çıkma elle izlenir.

## Savaş sohbeti ve bağlı kararlar

Yeni bir aksiyon tasarlarken kararın **ne zaman anlam kazandığını** belirle.

| Durum | Uygulama |
| --- | --- |
| Mühimmat, AP, hedef sayısı, ödeme | Cast öncesi seçtir ve önizle. |
| Etki kesin ve koşul sistemden okunuyor | Aynı çözüm işleminde uygula. Örneğin ölümcül darbede Beyaz sis. |
| İsabet veya kurtarma sonrası seçim gerekebilir | İlgili sonucu kaydet, yalnızca koşul gerçekleşirse bağlı sohbet kaydı oluştur. Yeni bir pencere açma. |
| Haritada temas gibi sistemin göremediği olay | Koşullu etkilerden başlat. Hedefi biliniyorsa bağlı kayıtta adıyla göster. |

- [battleEncounterStore.ts](../../src/lib/battleEncounterStore.ts) içinde sonuç kesinleşince pending listesine bir BattleMessage koy. Kaynağı, hedefi ve maliyeti yeniden sorma. Sabit hedefte EventGroup.fixed içinde row, stamp, sourceStamp ve gerekiyorsa link olarak özgün statü kimliğini sakla. Kaldırılıp yeniden eklenen satıra eski bağı uygulama. Serbest yönlendirmede Divert örneğini izle. Gizli hedefte çocuk kaydı DM sohbetine gönder.
- Uygulama ve vazgeçme seçeneklerini aynı kayıtta sun. Selection.skip ile atlamayı işle. Üst kaydı geri alırken bekleyen alt kayıtları sil. Uygulanan alt kaydı önce geri aldır. Etki, azalan eşya hakkı, initiative, death save ve bağımlı kayıtları aynı transaction içinde sakla. Bütün okumalar yazmadan önce yapılır. Bağışıklık kararı için işlemi tekrarlarken aynı zarları kullan.
- Chat komutu özel sheet erişimi sağlamaz. Savaşa bizzat eklediği görünür satırı olan oyuncu herkese açık mesajlardan uygulama, geri alma ve reroll başlatabilir. Firestore queuesResult yalnızca isteği yazar. Aktif DM ekranı kuyruğu otomatik işler. Oyuncuya hedefin gizli sheet verisini, envanterini veya receipt içeriğini gönderme. İzleyicinin hedef önerisi ve özel veri gerektiren seçimler DM incelemesine kalır. Ferferie düşüşünü DM uygular.
- [battleReplay.ts](../../src/lib/battleReplay.ts) yeni zarları ilk Cast girdileriyle üretir. Sadece zar ifadesi, sabit sayılar ve sonuç için gerekli alanları taşı. Tüm sheet’i veya envanteri mesaja koyma. Serbest JavaScript çalıştırma. Daha önce uygulanmış kaydın etkilerini tersine çevir, seçilmiş tek kaynağı harca, aynı hedef ve kararlarla çöz. AP, stok, Cast ve kullanım bedelini yeniden harcama. Reroll sonrası geri alma, kullanılan reroll hakkını iade etmez. Sonradan değişen bağı, kalkanı veya yenilenen hakkı ezme. Eski replay verisi bulunmayan kayıtlara düğme koyma.

### Bağlı sohbet kararları

Bir sonuç başka bir seçim gerektirdiğinde `battleEncounterStore.resolve` içinde aynı transaction ile `pending` kaydı üret. Kaynak satırını ve `sourceStamp` değerini koru. Hedef belli ise `fixed` ile satırı, oluşma zamanını ve varsa statü kimliğini bağla. Hedefi yeniden sorma. Gizli kaynak veya hedefin bağlı mesajını DM kanalına yaz. Ana işlem geri alınırken bağlı kayıtlar silinir. Uygulanmış bir alt işlemi önce geri al. AP, durum, doz, bağlantı ve statü farklarını `makeReceipt` ile izle. Karar ve maliyeti transaction içinde güncel sheet ile tekrar doğrula. Kuralları `battleLinks.ts`, seçim ekranını `BattleResolution.tsx`, entegrasyonu `battleLinks.emulator.test.ts` üzerinden incele.

- `performative` tam isabette Silence DC 10 için DM kararı üretir. `countermelody` en yüksek INT/WIS/CHA ile rakibe otomatik karşı zar attırır. Eşitlik Counterspell lehinedir. İstenirse aynı rakibin bekleyen Counterspell kaydı bağlanır. Başarıda o mesaj kilitlenir.
- `velocis` isabetinde mızrağın saplandığı hedef sabittir. Aktifleştirme 1 AP, CON ≤14 gerçek zırh ve HP kaybının aşağı yuvarlanmış yarısı, ikinci direnç yok. CON ≤7 ek olarak 1 tur Stun. Enjeksiyon 1 AP ve dolu Lumen'den 1 doz harcar. Çıkarma 2 AP, STR ≥18, 100 × hedef CON MOD. Bırakma ücretsiz. Her adım bağlı statünün hâlâ varlığını doğrular. Disguise saldırıda ıskada bile karşılıklı DEX atar. Temas için Koşullu etkileri kullan.
- `grenade` için haritadan 3 m adaylarını doğrula. Ayrton büyülü eşya taşıyan Humanoid, Aldric tüm büyülü eşya taşıyanları önerir. En düşük d100 eşitliğinde yalnız en düşükler tekrar atar. DM onayı HP 0 ve Defeated uygular.
- Tools of Banishment taşıyanın sohbet hasarı Kanıbozuk hedefi pozitif HP'den sıfır veya altına indirirse DM öldürme onayıyla aynı aktif statüyü 3 tura yeniler. Otomatik ölüm yok. `poxExtend` ana büyünün Unknown Disease hedef grubunu taşır. Görüş sona erince bir tur geçerli `poxRenew` kaydı da %10 maks. HP ile uzatabilir. İki yol da yeni, seviye 4, tek hedefli bir hastalık kaydı oluşturur.
- Arcane Catcher INT ≥18 durumunda son 60 mesaj arasında aynı görünürlükteki başka bir kaynağın bekleyen 1–4. seviye hedefli büyü gruplarını kilitler. `throwLink` yakalama statüsüne bağlıdır. 2 AP karşılığı ilk sonuç ve seçenekler korunur, Silence engellemez. Yeni bir büyüyü Play'den kullanmış gibi ikinci maliyet çıkarma. Başarısızlıkta ilk büyü normal şekilde uygulanır. Miktar girilmesi ayrı işlemdir.
- Vindicator Arms `coils` için kol silahının saldırı zarı olan modunu `coilShot` işaretle. İlk deneme hakkı ıskada da harcanır. İsabette WIS <20 ise bağlı kayıttan seviye 1–3 aktif tek büyü kaldırılır. `coilBlock` 2 Reaction AP karşılığı bekleyen hedefli bir büyüyü kilitler ve I.E.C. sonraki tur kapalıdır. Kurtarma temelli kapsüller ilk saldırı sayılmaz.
- Vindicator Head `cbs` iki hedefe kadar izler. Hedefin Reaction AP düşüşü başına bir AP verir. Blind, Silence, Stun ve Dazed durdurur. Artışları ve tekrar senkronizasyonu sayma. Haritada gizlenmeyi DM izler. Vindicator Body `afa` büyü hasarı zırha veya HP'ye ulaştığında +2 Pressure, seviye ≥4 ise +10 verir. Tavan 20. Haricen yapılan işlemleri elle girmeyi destekle.

### Statü üretmeyen ekipman pasifleri

Yalnızca kuşanıldığında geçerli bir özellik için envanter kaydında `grantedTraits` kullan. Örneğin Ak Budun Ceremonial Crown, `Understand All Languages` etiketini buradan verir. Tags → Ekipman etiketleri kaynağı ve etkinliğini gösterir. Hedef kurallarında `hasTargetTrait` kullan. Eşyanın stoğu bittiğinde, çıkarıldığında, Anti Magic veya Sibbir tarafından engellendiğinde bu etiketler kapanır. Kalıcı karakter etiketlerine yazma.

Koşullu rakamsal bonusları doğrudan eşyanın `effects` listesine ekle. Containment Marshall Seal aynı `skill_intimidation` alanına +2 ve `requiredTag` değeri `Horaghfus toprakları` olan +3 uygular. İkinci bir statü gerekmiyor. Eski kaydı taşırken hem kaynak eşyadaki statü üreten efekti hem aynı eşya ve efekt kimliğine bağlı aktif kopyayı dönüştür. Yalnızca aktif kopyayı silmek, sheet açılınca statüyü geri getirir. Süre, tetikleme, kullanım veya bağımsız kaldırma gerektiren statüleri koru.

### Gideon · mühür, koşullu büyüler ve bağlı eşyalar

- `smallChamber` seçeneklerindeki mühimmat kimliklerini koru. Kapasite 2, stok atış anında düşer. `reload` eylemi `rechargeActionId` ile tek bir hak ekler. Bedel normalde 1 Combat AP, üç turluk `Overlook` süresince 1 Movement AP. Büyük hazneyi değiştirme.
- `overlook` ayrıca sonraki tur başına kadar `Intercept` verir. Havadaki her büyü için mühür kimliğiyle ayrı kayıt açılabilir. Aynı görünürlükte bekleyen bir büyü seçilir. Görüş ve projectile niteliğini oyuncu doğrular. İşlemde kaynak kilidi, bir hak, mühimmat ve en fazla 5 duman birlikte kaydedilir. Geri almada aynı kaydı çöz. Aynı tur yeniden Cast eski mühür kimliğini geçersiz kılar.
- `vessel` ödeme ve çıkış seçeneklerini birleştirir. `vesselHide` → `vesselExit` veya doğrudan `vesselBurst` kullan. Hedefli korkuda sistemin `total > dc` kuralı için 14 yazılır. WIS 15 kurtarır. `Corpse Critical` ilk saldırıda tüketilir. `forcedCritical` isabeti ve iki kat hasarı garanti eder, doğal 20 yenilemesini taklit etmez.
- `passive: "schizophrenicPlague"` büyüde kalır. Mental tehditte önce Spell Shield, ardından pasif değerlendirilir. Sorcerer başarısız, Wizard/Witch INT 20+ ile geçer. Başarıda aynı etkileri yalnız asıl hedefe bağlı kayıtla sürdür. Başarısızlıkta pasif sahibinin WIS MOD değeriyle Psychic hasar ve isteğe bağlı dezavantajlı WIS 18+ kontrolü oluştur. Dışarıdan gelen denemeyi Koşullu etkilerden başlat.
- `blightForge` sonucu her üretimde yeni kimliğe sahip tek kullanımlık bir Item olur. `blightUse` kendi kimliğinden bir adet harcar ve açıklamayı hedefe taşır. `sigil` ve `temptingRay` için kararlar hedef satırı başına `Selection.decisions` içinde tutulur. Sigil avantajı etiketten gelir ve elle değiştirilebilir. Ray çekimi hasardan ayrı seçilir. MAP elle yönetilir.
- `loveHurts` alanı ekipmanda bağlılık, mod ve 0–10 şehvet yükünü tutar. Curse bağışıklığı bağı baskılar. WIS 31+ veya doğrulanan koşul bağı kaldırır. Her kuşanma yeniden bağlar. `loveAttack` için STR/DEX seçeneği ve `$loss` mesafe indirimi kullan. Kamçı isabetinde Daria veya Daria’nın hedefi Gideon için iyileşme uygulanır. İsim veya aynı adlı karakter etiketi tanınır. `temptingRay` için `embeddedSpellLevel: 4` ve `$charges` kullan. Yalnız seçilen yükleri harca. Bu özel mekanikleri basit JSON import formatıyla karıştırma.

### Gideon ekipman örnekleri

- [battleGear.ts](../../src/lib/battleGear.ts) kuşanılmış, stokta ve bastırılmamış eşyalara bakar. inspiration, mist ve sibbir otomatik mekaniklerdir. Bunları bağımsız Play düğmesi olarak sunma. Ferferie iki ilhamla yenilenir. Eşya reroll’unda seçilen d20 yüzü 1 gelirse DM için Downed ve bir başarısızlık kaydı açılır. Başka kaynaktan gelen doğal 1 bunu tetiklemez.
- Terror of Sibbir için isabet hem AC’yi geçmeli hem en az 18 olmalı. Zemini ve tek eşyayı bağlı kayıttan doğrula. Tags altında magical ve magicLevel kullan. Seviye bilinmiyorsa kullanıcı 5 veya altında olduğunu onaylar. disabledItemId eşyanın bonus, bağlı statü ve eylemlerini savaş boyunca durdurur. Büyü denemesinde WIS 18 altı korku ve sonraki tur kaybı doğurur. Scared bağışıklığını kontrol et. Banishment of Tiggir Airborne önerir, mesafeyi haritada doğrula.
- S.A.R.M. hareket ve kanca seçenekleri aynı 2 AP’yi kullanır. Kanca isabeti Grappled bağı açar. Çekmek 100 × (DEX MOD + 1) kesme hasarı verir. Bırakmak hasarsızdır. İkisi de aynı bağı kaldırır.
- Ilgen ilk kullanımda kaynağın avantajlı initiative zarını en fazla üç hedefin −6 initiative zarlarıyla karşılaştırır. Daha düşük atanların MAP’i sıfırlanır. Her hedef kendi tur başında kaynağın avantajlı WIS sonucunu geçerse kurtulur. Chains of Restrainment ayrı bir etkidir. WIS 16+ ile kurtulunur, Kanıbozuk saldıramaz ve zehirli hedef hareket edemez.
- Wayfinder ışığı 60 dakika, şarjı 1440 oyun dakikasıdır. Işıkta yaklaşan Kanıbozuklar Koşullu etkilerden seçilir. CON 14 ve altında bir tur sersemlerler. Marshall Seal için Horaghfus toprakları etiketi +2 üzerine +3 verir. Elemental ve özel dirençleri topla. Daria kolyesi ölümcül darbenin HP ve zırh kaybını Long Rest başına bir kez iptal eder. Beyaz sis bir tur iki yönde hasarı durdurur. Haritadaki 10 m alanı DM çizer.
- Emülatörde BATTLE_TEST_EMULATOR=1 ile battleGear.emulator.test.ts ve live-battle.spec.ts çalıştır. Bir oyuncunun DM’in özel hedefini okuyamadığını ve doğrudan yazamadığını ayrıca doğrula. Sohbetten uygulama, tekrar atma, alt kayıt ve geri alma senaryolarını birlikte dene.

## Talent sayfası ve mühendis ekipmanı

### Envanterden üretim

- Inventory → Edit Item → Actions → Add Craft Recipe ile malzemeleri ve tek üretimin çıktısını seç. Malzemeler ve ürün kalıcı kimliklerine bağlanır. Maliyet ve kazanımları sonradan Edit action → Otomasyon üzerinden değiştirebilirsin.
- Kartlar tarifleri `craftAmmo` ve Basic/Other üretim eylemlerinin stok kazanımlarından bulur. Açıklama metni ve onarım eylemleri tarif sayılmaz. A.E.G.I.S. FRAME gibi ortak bir kaynaktaki seçenekleri ürünlere kopyalama. Birden fazla tarif varsa kullanıcı kaynağı seçer.
- Craft tek üretim yapar. Yanındaki ok toplu üretimi, gereken malzemeleri ve eldeki miktarı gösterir. Önizleme ve uygulama Play ile aynı eylem ve seçenek kimliklerini kullanır. Tüketilebilir bir eşyayı kendi kartındaki tarifle üretmek, ürünü ayrıca harcamaz.

### Yol malzemeleri

- Yüzdelik can iksirinde `injection.kind = healPercent` kullan. `drink` eyleminin kendi statüleri hem içildiğinde hem S.I.M. enjeksiyonunda uygulanır. `Superior Vitality` bir CON MOD ekler. `Refresh Dose` aynı statünün süresini yeniler. Sistemin açık tekrar kuralı varsa o kural geçerlidir.
- `onConsume` yalnızca birim stok ödendiğinde çalışır. `wakeAndRest` uyku etkilerini kaldırıp süre geçirmeden Long Rest uygular. `satiety` açlığı kaldırır. Tam doygunluğu kullanım eylemine statü olarak ekle.
- `Cricket Jump` zıplama mesafesine 30 m ekler. `Mastercrafted Featherfall` için düşme veya itilerek yere çarpma hasarını ve statüsünü `Fall`, `Ground Impact` veya `Push Impact` olarak belirt. Sıradan itme, sersemleme ve fiziksel hasar korunur.
- `hourlyProduction.resourceId` eşyanın bir `resource` değişkenini gösterir. Her 60 oyun dakikasında `amount × adet` kadar üretir. Kalan dakika eşyada tutulur. Sheet, Quick Tools ve savaş takibi aynı oyun süresini kullanır.

Kalıcı sınıf, meslek ve ekonomi kurallarını karakterin `features` dizisine koy. Geçici etkiler `statuses` içinde, kuşanma bonusları doğrudan envanter öğesinin `effects` alanında kalır. Kalıcı bir bonusu aynı zamanda bir aksiyonun içine kopyalama. Özelliğe sabit bir kimlik, ad, açıklama, grup, etkiler ve gerekiyorsa aksiyonlar ver. Inventory ve Spells yanındaki Talent sekmesi kalıcı yeteneklerin düzenlendiği yerdir. Play → Talent pasifleri ve aksiyonları gösterir. Arama, Combo, Favorites, Test Mode, kopyalama ve Version History bu kaynağı destekler. Yeni kaynak bir karakter sheet alanı. Aksiyon JSON içe aktarımına yeni bir üst düzey alan eklemez.

- Karttaki kalemle ad, grup, açıklama, etkinlik, kalıcı bonus, deney reroll hakkı, savaş ödülleri, yerel değişkenler, zarlar ve kullanım yenilenmesi düzenlenir. Aksiyonun kalemiyle maliyet ve hedef otomasyonunu bağla. Kalan, üst sınır, yenileme zamanı ve her yenilemede kazanılan hak sayısını doldur. Sınırsız kullanım için bu alanları boş bırak.
- Aynı aksiyon Talent ve Play'de aynı kimliği ve hakları paylaşır. Bir talent devre dışıyken bonus, deney ve ödülleri uygulanmaz. Eski Combo referanslarını silme. Silme işleminden önce kullanıldığı Combo adımlarını kaldır. Bir ekipman üzerindeki önceden yapılmış kalıcı atölye geliştirmeleri ekipmanla kalır.
- Aldric (NEW) üzerinde Ark Armatech, Arcana, Engineer, Special gruplarında toplam 12 talent var. Scrap Contracts oturum ödemesini içerir. Mühimmat üretimi A.E.G.I.S. FRAME ekipmanının bir seçeneğidir. IMMORTAL'ın Yaşlanmaz etiketi yeteneğin `grantedTraits` alanından gelir ve Age Manipulation kontrolüne katılır. Bu etiketi kalıcı karakter etiketlerine ikinci kez ekleme.
- Character Rules → Talent Library şablonları ortak sistem verisidir. Özel karakter verisini izinsiz yayımlama. Irk ve sınıf eşleşmeleri birlikte aranır. Seviye sınıf seviyesidir. Şart kaybolduğunda karakterdeki kopya ve yerel düzenlemeler korunur. Talentin grup yolu ile çalışma tipi bağımsızdır. Tek kayıt aktarım biçimi `{"schema":"inoraxium-character-entry","version":1,"kind":"talent","entry":{...}}` şeklindedir. Kopya yeni bir kimlikle başlar. Envanter bağlantılarını doğrula.
- Character Rules → Sessions katılımcıları karakter kimlikleriyle tutar. Başlangıç ve bitiş, düzenlenebilir sheet açıldığında işlenir. Geliri tek bir `sessionIncome` aksiyonuna bağla. Aktif oturum katılımcısı ödemeyi bir kez onaylayabilir. `talentState` oturum tahsilatlarını, olayları ve malzeme küsuratlarını saklar. DM düzeltmesi bağımsızdır. Nakit için sayısal `gold` kullan. Banka, şirket ve yatırım bakiyeleri bağımsız kalır.
- Savaş ödüllerinde `battle-start` ve `battle-end` tetikleyicilerini kullan. Eski `rewards` alanları aynı ödeme ile birlikte bulunmamalı. Tekrar inisiyatif atmak yeni savaş başlatmaz. Stokları silmek yerine miktarı sıfırla. On Hit ve Critical, Battle Tracker hedefe uygularken çözülür. Tetikleyici çıktıları yeni bir zincir başlatmaz.
- `experimentRetry` yalnız ilgili başarısız deney zarları için sınırsız elle seçilen bir kaynaktır. Aksiyonda deney türünü belirt. Başarı DC değeri girilirse ilk zarla karşılaştırılır. DC yoksa başarısızlığı kullanıcı doğrular. Banka ve eşya hakları değişmez. `precision` ve `counterweight` ile açılan Tags → Atölye bölümünde yalnız dürbünü veya protezi gerçekten takılmış ekipmanı işaretle.
- `groupActions` aynı ekipmanın seçeneklerini tek kartta gösterir. Kimlikleri koru. Üretimi mühimmatın stok miktarına bağlama. `craftAmmo` üretim adedine göre seçenek içindeki araç maliyetini ve ürün sayısını çarpar. Tool Discipline yalnızca basic ve repair üretimlerinde, varsayılan olarak da craftAmmo için malzeme harcamasına uygulanır. Küsurat malzeme başına sonraki ödemeye aktarılır. AP etkilenmez.
- `sim` Consumable → Potions içinden tek doz seçer ve savaşta 1 AP harcar. `inject` yalnızca hazırlanmış doz için stoktan bir düşer ve seçimi temizler. Tur başında otomatik tüketim yok. `drink` aynı iksiri doğrudan içer. Tags → S.I.M. ile HP, yüzde veya açıklama statüsü tanımlanabilir. Özel iksirlerde tanım yoksa ilk bağlı aksiyonun kazanımları ve kendi üzerine uyguladığı statüler kullanılır. Hedefli veya özel zar gerektiren etkileri ayrıca modelle. Can iksiri hazırken Decay yoksa Downed turunda sohbetten uyar, varsayılan death save'i otomatik atma. Sonucu oyuncular elle işler.
- P.N.E.U.M.A. taşırken savaşta ödenen MAP ve tracker üstündeki MAP eksiltmeleri Pressure kazandırır. Yürüyüş dışındaki elle düzeltmeleri dikkatle yap. Savaş dışı hareket kazanımını DM belirler. Sandevistan ücretsiz açılıp kapanır. Etkinken 10 altına harcama yok. Long Rest 20 Pressure verir, sayacı ve Mending nesne listesini sıfırlar. İkinci açılış CON 15, sonraki açılışlar INT 18. Hatalı ekipman kontrollerinde tracker kullanıcının kendisini sabitler, ceza sohbetten uygulanır. Reaction kısıtı hedefli, Reaction AP maliyeti tanımlanmış sonuçlara uygulanır. Saha dışı tepkiler ve elle AP düzenlemeleri DM takibindedir.
- Hook Needle isabette zırh ve HP’den gerçekten eksilen miktarın yarısını kaydeder. İki tur boyunca harcanan MAP başına bu miktarı tekrar direnç uygulamadan kullanır. Sırt koruması ve Obscura seçimi hedefin ekipmanına bağlıdır. Hedef sheet'ini göremeyen oyuncuya özel ekipman bilgisi gösterme. Böyle durumlarda DM uygular.
- `src/lib/engineer.test.ts` ve `src/lib/battleEngineer.emulator.test.ts` kalıcı kurallar, iksir hazırlama, kullanım sayacı, Hook Needle ve geri alma için örnek içerir. Canlı sheet verilerini ve erişim bilgilerini test dosyalarına koyma.
