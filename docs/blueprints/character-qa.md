# Karakter otomasyonları · test ve devir rehberi

Bu belge mevcut karakterlerin otomasyonunu kullanıcıyla birlikte sınarken uygulanacak oyun kararlarını ve test kapsamını kaydeder. Yeni karakter veya aksiyon üretilirken [karakter otomasyonu rehberi](character-automation.md), [karakter JSON sözleşmesi](character-blueprints.md) ve [aksiyon JSON sözleşmesi](action-blueprints.md) esas alınır. Battle Tracker için [savaş rehberi](../live-battles.md) de okunmalıdır. Dört karakterin 66 büyüsünün otomasyon ve manuel kalan kısımlarının özeti [büyü denetiminde](character-spell-audit.md) bulunur.

## Mevcut durum

- Otomasyonlu dört kopya Julius Vane (NEW), Ayrton Octappen (NEW), Gideon Blackwood (NEW) ve Aldric Vorn Arkwright (NEW). Bu dört kayıt private olarak CptShape hesabına bağlandı. Orijinaller ayrı kayıtlar. Görev sırasında canlı adı, kimliği, sahipliği ve erişim durumunu tekrar doğrula.
- 66 büyü ve ilgili ekipman, eşya ve statüler aktarıldı. Sağlık kontrolü ve simülasyon geçti. Bu sonuç tüm oyun kurallarının kullanıcı tarafından kabul edildiği anlamına gelmez. Oynanış denetimi sürüyor.
- Spell Shield (2757d3bd) ve hedefe bağlı saldırı zarları (8ad7f9c9) canlıya yayınlandı. Gideon şablonu yeni kurala göre güncellendi. Mevcut aktif statü, kullanım hakları, HP, AP ve savaş durumu korunarak çalışıldı.
- Kullanıcı action action test ederken saptadığı sorunu anlatacak. Gideon için önce Spell Shield ve Tools of Banishment üzerinde çalışıldı. Bu özellikler için otomatik testler geçti. Kullanıcı Tools of Banishment son sürümünü henüz oynanışta doğruladığını bildirmedi. Sonraki büyü Purifying Scorch olabilir. Kullanıcının getirdiği sırayı izle.
- Battle Sandbox ve Combat Debug Log tasarım önerileri olarak konuşuldu. Bu aşamada mevcut Test Mode'u kullan. Yeni kapsam açılmadan Sandbox geliştirme işine girme.

## Değişmez oyun kararları

- Tüm küsuratlı mekanik sonuçları aşağı yuvarla. Sayısal direnç eksi ise hasar artar. IMMUNE sıfır hasar verir. Farklı hasar türlerini ayrı hesapla.
- Hedef seçimi Cast sonrası Battle Chat'te gerçekleşir. Oyuncu önerir, DM uygular. Etkiler, kaynak bilgisi ve geri alma kaydı tek işlemde işlenir. Cast bedeli ilk kullanımda bir kez düşer. Hedefe uygulamanın geri alınması Cast bedelini iade etmez.
- AP gereksinimleri savaş dışı kalkar. Diğer kaynak maliyetleri ile kullanım sayıları sürer. Combo yalnız sırayla kullanılabilecek düğmeleri barındıran plan listesidir.
- Hedefin AC değeri aşılmalıdır. Doğal 1 isabet etmez, doğal 20 hasarı iki katına çıkarır. AC aşılamadığında Light zırhta hasar yok, Medium ve Heavy zırhta yarı hasar uygulanır. HP sıfıra inince ölüm veya Downed geçişi kendiliğinden yapılmaz.
- Downed geçişini DM seçer. 10 ve üstü başarı, doğal 1 iki başarısızlık, doğal 20 iki başarı. Üç başarı veya başarısızlıkta sayaç durur. Son durum değişimini DM yapar. Başlangıç başarısı ve sürekli zar bonusları ayrı mekanizmalardır.
- İzinli oyuncu karakterini savaşa kendisi bağlar. Aktif DM bağlı sheet'i doğrudan düzenleyebilir. Geçici örnek ve Quick Character kendi savaş verisini kullanır. Global Undo ve Version History farklı kapsamları korur.
- Konum, mesafe, alan, itme, temas ve görüş OBS battle map üzerinde izlenir. Siteye konum feed'i bağlı değil. Koşullu etkiler listesinde gözlem gerektiren olayın tetikleyicisini göster. Otomatik kurtarma ve savunmalar için ayrı reaction penceresi açma.
- Karakter türleri Tags ile kullanıcı tarafından etkinleştirilir. Örneğin Kanıbozuk, Kadim ve Vampir ayrı etiketlerdir. Statünün kendi adı değişse bile mekanik etiket çalışmalıdır. Etiketler başlangıçta kapalı. Hedefe bağlı saldırı bonusu için statüde targetRolls kullan.
- Önizleme ve sonuçta ilk satırda etkileri, alt satırlarda hesap ve koşulları göster. Discord ve Battle Chat farklı ayrıntı seviyelerindedir. Chat hedef çözümündeki ikinci zar Discord'da gönderilmiş ilk Cast mesajını geriye dönük değiştirmez.

## Gideon Blackwood (NEW) · test sırası

Aşağıdaki tablo mevcut otomasyonun kapsadığı davranışı ve test edilecek alanı kaydeder. Her satırı güncel sheet açıklaması, makrolar, etiketler ve kodla karşılaştır. Kullanıcı bir mekanik değiştirdiğinde bu belgeyi de güncelle.

| Büyü | Beklenen davranış ve önemli test |
|---|---|
| Spell Shield | Bir hedefi Long Rest'e kadar korur. Hedef sheet'te ve Koşullu etkilerde kalkan, Gideon'da hedef adını taşıyan takip statüsü görülür. Hedefli büyü uygulamasında Yine de uygula veya Spell Shield harca seçenekleri gelir. Harcama bu hedefteki tüm büyü etkilerini iptal ederek iki bağlı statüyü kaldırır. Yeni hedef önceki bağlı kalkanı kaldırır. Aynı savaş içindeki aktarımı, kendi üstüne kullanım, çoklu hedef, geri alma ve yeni kalkanla eski kararın geçersizleşmesini dene. |
| Tools of Banishment | Üç tur boyunca Kanıbozuk hedeflere saldırı avantajı. Hedef seçerken kural görünür. DM Uygula dediğinde gerekiyorsa ikinci d20 atılır, aynı saldırının bileşenleri ortak zar kullanır. Zaten avantajlıysa korunur, dezavantajlıysa ilk d20 normal zar olarak seçilir. Doğal 1/20 ve AC son seçilen yüzle çözülür. Chat yeni Attack değerini ve yüzleri gösterir. Undo ve yeniden uygulama aynı ek yüzü kullanır. Kanıbozuk olmayan hedefe ek zar yok. HP sıfıra düşerse bağlı DM kararı üç tura yeniler. Harici öldürme için Koşullu etkiler de kullanılabilir. |
| Purifying Scorch | 125 × (INT MOD + 1) Holy hasar. Her seçili hedef için ayrı Normal ×1 veya Zehir/hastalık ×3 seçimi zorunlu. Aktif Poison/Disease veya arındırılmamış taşıyıcı etiketi ×3 ön seçer, diğer görünür hedefler ×1. DM her hedefte seçimi değiştirebilir. Etkilenen hedeflerin zehir/hastalık statüsü temizlenmesi ve taşıyıcıya Cleansed kaydı korunur; chat arınmayı ve bu etkileri verme yeteneğinin kaldırılmasını özellikle DM’ye hatırlatır. 10 m konisini DM seçer. Aynı Cast içinde karışık çarpanlar, hasar direnci, kalkan ve geri alma testleri. |
| Detect Tainted | 10 m içinde Kanıbozuk algılama. DM algılananları bildirir. Kadim vampir, kurt adam ve cadı istisnalarını oyun kuralı olarak koru. Cast yalnız kullanım kaydı ve normal AP ödemesi üretir; hedef seçimi, hedef veya kullanıcı statüsü ve Etki ekle düğmesi yok. Battle Chat sağ tık ile kaynak büyü kartı okunabilir. |
| Poxmaster’s Will | Kanıbozuk kaynaklı büyüde Acid, Poison, Disease, Mad veya Scared etkisi yerine maksimum HP %20 iyileşme. Poxmaster yemini bozuk etiketi bu pasifi durdurur. Yemin koşulunu oyuncu/DM işaretler. |
| Infecto Parabellum | Üç farklı bileşen seç, tek üretim hakkı öde ve chat hedef seçimiyle doğrudan uygula. Üretim hakkı +1 ile manuel yenilenir (maksimum 3). Anlık Poison 20×Level, Decay iyileşmeyi hasara çevirir, azami MAP −2, iki tur hedefe özel duvar arkası görüş, Darkvision kaybı, menzilli ve Perception zarına −1, iki tur başı 10×Level Poison, STR zarına −1, tur başı CON 11+ veya tur atlama, Cüce metali hariç zırha iki kat hasar. Süre yazmayan etkiler savaş boyu. Kalkan ve geri alma testleri; OBS görüşünü DM izler. |
| Pox-Seer | Bir turluk görüş ve hedef hastalığı. Aktif görüşü karttan veya süre bittiğinde bağlı sohbetten %10 maksimum HP harcayarak bir tur uzat. İki yolda da yeni Unknown Disease hedef seçimi gelmeli. Yetersiz HP veya görüş yoksa engelle. Bakteri toplama konumunu OBS üzerinden seç. |
| Pox Bomb | Seçilen alandaki hedeflerde Poison/Disease, Heavy armor, AC −5 ve MAP −5 etkisi. Alan 12 m. Alan üyeliğini ve süresi dolduğunda modların geri gelmesini kontrol et. |
| Poxigor Bioknight’s Bless | İyileştirme ve hedefin seçim listesi. Aktif 1–3 seviye büyüler ve ayrıca Poison/Curse/Disease varsayılan seçili. Diğer statüler kapalı; DM her birini ekleyip çıkarabilir. Yalnız seçilen kimlikler kaldırılır, undo geri getirir. Eski seviye bilgisi olmayan statüleri manuel denetle. |
| Sanctum Savior | İmparatorluk toprakları etiketi, %25 maksimum HP bedeli, WIS 11+ seçilen havuz, aksi halde rastgele havuz. Silence, Unconscious ve aktif seviye 4 büyü engelleri. Önceden alınan anlık seviye 4 hasar ve harita havuzu DM takibinde. |
| Command Bad-blood | 30 m adayları. Normal Kanıbozuk otomatik, Kadim için Gideon WIS DC karşısında WIS, ölümcül hasta Kanıbozuk olmayanlar için avantajlı WIS. Uygun etiketi olmayan hedefte DM bir defalık Ölümcül hasta olarak uygula seçebilir; kalıcı tag değişmez. Etiketler, eşitlik ve çoklu hedef sonucu denetlenir. |

| Marshall’s Overlook | 2 AP. Küçük hazneyi 2/2 → 0/2 boşalt. Tek Reload 1/2 yapar. 3 tur 1 MAP, ardından 1 AP. Sonraki tur başlangıcına kadar havada vur. Geri almada büyünün kilidini, mermiyi, dumanı ve hakkı kontrol et. |
| Corpse Vessel | 1 AP ve 3 MAP yollarını ayrı dene. İçeride kal, ücretsiz çık. İlk saldırıda doğal 1 bile kritik vurmalı. İkinci saldırı normal. Bakan hedeflerde WIS 14 tur kaybı, 15 kurtuluş. |
| Schizophrenic Plague | Fear, Charm, Mad, Hypnosis ve Mind Control ile dene. Sorcerer, Wizard/Witch ve diğer sınıf sonuçlarını kontrol et. Başarıda etkiyi bir kere uygula. Başarısızlıkta 150 × (WIS MOD + 1) Psychic ve dezavantajlı WIS 18+ kaydı. |
| Blight Forge | Farklı açıklamalı iki eşya üret. Her biri Item içinde kendi stokundan bir kez kullanılmalı ve yalnız kendi açıklamasını aktarmalı. |

### Gideon ekipmanları

- Sigil için farklı bakış süreleri ve avantaj seç. Kısa bakışta zar atılmaz. Uzunda WIS 20+ direnir. Cleric, Paladin, Cüce, Hexenkommissar ve elle değiştirmeyi dene.
- Love Hurts Play üzerinde görünür olmalı. Curse bağışıklığı olmayan kişide bırakma engelini ve WIS 31 sınırını dene. Şehvet 0–10, mod değişimi ücretsiz. Daria ile Gideon yönlerini ve üçüncü kişide normal hasarı doğrula. Ray ışın ve çekim ayrı seçilir. 1 tur boyunca tekrar açılamaz. Harcanan yük başına 30 Psychic, kamçıda kalan yük başına 50 ek iyileşme.

- AA Triventus Concordia Rifle küçük/büyük hazne ve mühimmat alt seçeneklerini kullanır. Küçük hazne 30 m, 2 Combat AP, seçilen Demir/Gümüş/Anti Şekil Değiştiren/Lust mermisinden bir adet ve maksimum 5 olacak şekilde +1 duman. Büyük hazne 8 m, 2 Combat AP, 1 Büyük Mermi, 3 duman; ana hedef ve arkasındaki 9 m koni ayrı hedef grupları. Kuşanma şartı ve kaynak yeterliliği Cast öncesinde kontrol edilir. Attack 1d20 + DEX MOD + 1; küçük ana hasar 100 × (DEX MOD + 1) × 1,25, büyük ana hasar 180 × (DEX MOD + 1) × 1,25, koni 180 × (DEX MOD − 2) × 1,25. Nişangâh +1 ve barrel forging ×1,25 yerel değişkenlerden gelir. Seçilen geçerli mühimmatın stoğu yalnız bir kez düşer.
- Demir mermi standart hasar. Gümüş mermi Kanıbozuk için iki kat hasar seçeneğini kendi envanter açıklamasında, Discord ve Battle Chat'te açıkça gösterir. Kanıbozuk etiketi varsa ×2, yoksa normal hasar otomatik seçilir; DM her iki seçimi de değiştirebilir. Anti Şekil Değiştiren mermi isabette mevcut Transformation / Polymorph etkilerini kaldırır ve 3 tur Shape Lock uygular. Yarım hasarlı ıskalamada kilit uygulanmaz. Lust için yalnız mühimmat adını raporla.
- Küçük hız iksiri hemen +2 MAP ve iki tur +2 M.AP verir. Speed Potion bittiğinde Exhaustion bir artar. Tentürdiyot yalnızca yarayı dezenfekte eder.
- Kan kaynatıcı iksir kullanıldığı andaki 3 + CON MOD tur sürer (en az 1). Isırıkla hasar kadar iyileştiren saldırıda hasar işlemine `mechanic: "bite"` ve `leech: true` ver. Boiling Blood aktifse saldırgan iyileşmek yerine o kadar hasar alır. Manuel ısırıklarda Koşullu Etkiler’den miktarı girip ısıranı seç. İki yolu aynı ısırıkta kullanma.
- Armor/Misc incelemesi: Containment Marshall Armor kuşanma bonusları ve direnç/immunity alanları tanımlı; Poison/Disease gibi eşleşen statüleri uygularken DM bağışıklık kararını verir. Pox Bomb iki etiketli tek statüdür. Terror of Sibbir için Scared, Fear ile eşleşir. Trader's Armor kuşanıldığında ilk death save için deathSave.initialSuccess 1 verir. Ak Budun Ceremonial Crown dil özelliğini ekipman etiketinden alır. Containment Marshall Seal Intimidation için doğrudan +2, Horaghfus topraklarında toplam +5 verir. İki eşya statü üretmez.
- Wayfinder'ın Yüzüğü +2 Awareness ve 60 dakika ışık verir. 1440 dakika şarjı ve Koşullu etkilerden yaklaşan Kanıbozuk seçilince CON ≤14 için bir tur sersemlemeyi kontrol et. S.A.R.M. Mk1 AC üstünde isabette çek veya bırak kaydı üretir. Çekme 100 × (DEX MOD + 1) kesme hasarı verir.
- Ferferie Mumyalı Kolye Long Rest başına 2 Inspiration verir. Reroll yaparken kaynağı seç. Savaş sohbetinde doğal 1 geldiğinde DM kararından Downed ve 1 başarısızlığı doğrula. Ilgen Yasaları için en fazla üç hedefte initiative −6, kullanıcıda avantaj, zincirlenenlerde tur başında karşılıklı WIS ve kullanıcı avantajını doğrula.
- Gloves of Sibbir & Tiggir Heavy Armor ve 5000 zırh, Banishment için WIS 18+ ve mevcut HP %60 hasar çözümü var. Havada/zeminde kontrolü harita üzerinden yapılır. Terror of Sibbir için isabet ≥18 ve AC üstünde olunca bağlı mesajı, büyülü eşya askıya almayı, büyü denemesinde WIS kurtarmayı ve tur atlatmayı doğrula.
- Daria Blackwood'un Özel Yapım Kolyesi savaş hasarı ölümcülse Long Rest başına bir kez tüm darbeyi iptal eder. Bir tur Beyaz sis sırasında alınan ve verilen hasarı, geri almayı ve kullanımın geri gelmesini test et. 10 m sis alanını OBS üzerinde takip et.
- Silah, kolye, zırh, mühimmat, sarf eşyası ve pasifler için gerçek inventory kaydını incele. Açıklamadaki kural ile efektin kaynak kimliğini karşılaştır. Eski statünün mükerrer bonus üretmediğini doğrula.
- HP ve diğer mevcut değerler oyun sırasında değişebilir. Test edebilmek için canlı karakterin kaynaklarını yapay olarak doldurma. Oyuncunun bilinçli istediği değer düzeltmesini ayrı tut.

- Ayrton için Asit Immunity enjeksiyonu geçici Acid bağışıklığı verir. Ferferi laneti Curse, Cunning Stab kanaması Bleed kullanır. Aldric F-04 Flash Canister için Blind, Hook Needle için Bleed kullanır. Julius Irritating Melody ikinci etkide TAUNT, Calming Melody ikinci etkide SLEEP kontrolü yapar. Revân lanetini Curse ile kontrol et. Gideon Infecto Parabellum süreli zehri Poison taşıdığı için engellenebilir, diğer bileşenleri bağımsız çöz.

### Kontrol edilmesi gereken sınırlar

- Kalkanın karşılıklı bağları savaş satırı ve mevcut savaş kimliğiyle çözülür. Savaş değiştirme, bağımsız Long Rest veya statünün elle silinmesi sonrası eski takip bağlantısını kontrol et. Bu durumların tamamı birlikte test edilmiş sayılmaz.
- Hedefe bağlı saldırı yalnız Attack verisi taşıyan Battle Chat olaylarında çözülür. Hedefi sonradan tanımlanan düz metin zarlarda orijinal d20 yüzlerinin tamamı bulunmayabilir. Karmaşık ek zar formüllerini doğrudan sabit bonus gibi değerlendirme.
- Hedefe bağlı ikinci d20 ile doğal 20 kullanım yenilemesi ve Discord paylaşımı ayrıca denetlenmelidir. İlk Cast sırasında yapılan doğal 20 yenilemesini hedef çözümündeki nihai zarla aynı anda tetiklenmiş kabul etme.

## Diğer karakterler için onaylanmış özel kararlar

| Karakter | Karar |
|---|---|
| Julius | Heal %30 + 2×CHA MOD, ekstra hedef 1 Combat AP. Encouriging Speech 1 + harcanan Reaction AP hedef sayısı, tam HP'de 2 AP indirim, aksi halde direnç sonrası zırh ve HP'den düşen toplam kadar iyileşme. |
| Julius | Vos Can Magicae 100×(alan sahibinin INT MOD + 1). Magical Melodies CHA toplamı WIS DC, aynı his tekrar edince gelişmiş etki eskisinin yerini alır. Mental INT/WIS/CHA için Happy/Sad d4 ve Friend/Hopeless avantaj/dezavantaj. Mental temizliği DM yönetir. |
| Julius | Crystal Violin her hasar veren Bard büyüsüne %50 ek ses, Resonant uygun büyünün iki bağımsız zarı ve tek maliyeti. Tritone sabit Si/Re/Fa, her nota hakkı üç tur. Re/Fa kombosu hasarı normal AC'ye tabi, itme AC'den bağımsız. Fa için Psychic ve Ses ayrı dirençler. Performative Fighter isabetinden sonraki DM kararı 1 tur Silence verir. Countermelody rakibin en yüksek mental MOD'unu seçer. |
| Julius | Sing the Pain Away ham hasarı isabet kontrolünden sonra ve dirençten önce böler. Koruyucuya ücretsiz, başka hedefe yönlendirirken koruyucudan 1 Reaction AP. Alan ve itme OBS üzerinden izlenir. Rhythm of Evasion Silence veya Su altında etiketiyle bastırılır. |
| Ayrton | Disguise AP veya MAP seçimi, temasta Koşullu etkilerden, saldırıda otomatik karşılıklı DEX. Cunning Stab silah ve önden/arkadan seçimi. Stat Exchange manuel zar öncesinde veya Tracker hedef çözümünde otomatik kurtarma öncesinde en yüksek MOD seçimini sunar. Forced Therianthropy ilk ve sonraki CON 12+, çoklu hedefi sürdüren INT 13+, son bağlantı kalktığında sahibin statüsü kalkar. |
| Ayrton | Age Manipulation savaş dışında istekli INT 9+, isteksizde karşılaştırma. Savaşta yüksek MOD +2. Çocuk/yaşlı durumunda WIS hariç beş MOD −3. Body Elasticity 4,5 m'de +1, 6 m'de +2, bir sonraki uygun zara tek kullanım. Blood/O₂ tüm ilgili actionlarda bar ve eşik uyarısı. |
| Ayrton | Hemorrphology tarif miktarı 0 olsa da üretilebilir. Blood maliyeti tarif başına; Lumen doz adedi seçilir, seçilen iksirin Blood maliyeti dozla çarpılır. Sinomorph ilk kullanım 2 AP, tekrarlar açıklamaya göre. Repeat içeren 14 etkiyi Next Turn sırasında seçerek sürdür. Seçilmeyenin hem bağını hem etkisini kontrol et. Risk kontrolü otomatik hesaplanır, kalıcı debuff DM kararıdır. |
| Ayrton | Vordigor 18+ tam isabet, 5 nesil klon, Mirror Image. Sumatra zırh ve HP iadesi, iyileşme, son hasarın bir kez tüketilmesi. Ferferi 3/3, ödeme seçimi, son hak sonrası Reaction kilidi, Long Rest. |
| Ayrton | Ideal Self üç MOD puanı, Perfection Projection havuzu, Mirrorcraft CON 10+, Vanity/Hunger bağlı sonuç, önce çocuk mesajı geri alma. Extra Turn sonunda sıra normale dönmeli. Carry the Burden hedefte 1 HP bırakır ve saldırının son kaybını kaynağa aktarır. Ayrıntılar [otomasyon rehberinde](character-automation.md#ayrton-octappen-new-ve-sinomorph). |
| Aldric | A.E.G.I.S. FRAME iğne/kapsül modülü uygun kaynağı seçer, 2 AP ve bir mühimmat. Pressure açıklamada harcama öngörülmedikçe yalnız bonus verir. Arcane Catcher INT 18 başarılı, başarısızlıkta depolanan hasarı mesajı açan kişi girer. Başarıda asıl büyü kilitlenir ve 2 AP ile aynı gruplar fırlatılır. |
| Aldric | Risk Analysis, Project Analysis, Kinetic Calculation, Anti-projectile Field ve Rebalance konuya özgü bağlı statüleri kullanır. Field seviyeye göre engeller/yarılar veya geçirir, yakalanan nesne tek kullanımlık alınır/bırakılır. D-02 hasarda STR kontrolü ve koşullu yürüyüş DEX kontrolü, başarısız yürüyüşte turu DM bitirir. H-03 hareket kanaması ve maksimum MAP kontrolü otomatik. |

### Bağlı kayıt kontrolü

- Velocis için isabet, CON 14 ve 7, Stun bağışıklığı, dolu doz, STR 18, bırakma ve alt işlemleri ters sırada geri almayı dene. İki karakterin Apocryphal Sin Grenade önerileri farklıdır. Kül kararını reddetmeyi ve geri almayı dene.
- Aldric için V.E.N.T.R.I.X ilk saldırı ve ıskadan sonra ikinci deneme, WIS 20, tek statüyü kaldırma, C.B.S. hedef değiştirme, manuel Reaction azaltma, Blind, A.F.A. zırh kaybı ve 20 tavanı kontrol et.
- Bağlı hedefte başka kullanıcıyla işlem, kullanımdan önce statünün sona ermesi, kaynağın savaştan ayrılması ve aynı mesajı iki kez uygulamayı dene. Canlı kayıtları test verisi olarak değiştirme.

## Verimli doğrulama ve canlı uygulama

1. Repo kökünde git durumunu kontrol et. Kullanıcıya test edilen eylemden beklenen davranış, bulunan somut hata ve değişiklik hakkında kısa bilgi ver.
2. Bir sorun yalnız sheet verisindeyse kodu değiştirmeden ilgili kaydın doğrulanmış alanlarını güncelle. Kodu değiştirmek gerekliyse normal giriş noktalarını Play, Combo ve embedded Battle Tracker açısından denetle. Statü veya aksiyon kimliklerini gereksiz değiştirme.
3. Yerel ve emülatör testleri için örnek karakterler kullan. Test Mode kaynakları ve gerçek sohbet/Discord'u etkilemez; kapsamı Play Cast/Use ile sınırlıdır. Gerçek testte webhook'a mesaj gönderme. Gizli karakter exportlarını, tokenları, .env dosyalarını ve debug loglarını repoya koyma.
4. Küçük değişiklik için doğrudan ilgili birim testi ve TypeScript kontrolü. Hedef çözümü veya yetki/tur durumunu değiştiren özellikte ilgili entegrasyon testi (emülatör) ve daraltılmış tarayıcı senaryosu. Paylaşılan kodun kapsamlı değiştirilmesinde geniş regresyon seti. Yayından önce build. Başarılı testleri gereksiz tekrarlama, hataları ele al ve sonucu doğru raporla.
5. Yayın main üzerinden GitHub Pages. Kullanıcının bu otomasyon çalışması için izin verdiği yayın akışını kullan. Kod yayını gerekiyorsa ilgili workflow'un başarılı olduğunu ve yeni asset'in canlıda servis edildiğini doğrula. Firestore rules değişirse AGENTS.md emülatör, aktif release, rules-only deploy ve sonradan doğrulama talimatlarına uy.
6. Canlı veri taşımasında güncel belgeyi oku, alan bazlı değişikliği hazırla, Version History kaydı oluştur, updateTime önkoşulu ile yaz ve geri okuyarak doğrula. Eski snapshot ile yeni oyun verilerini ezme. Dört karakter kopyasını tekrar yaratma.
7. Yapılan değişikliği rehberde ilgili mekanik altında kaydet. Kullanıcıya manuel kalanları ve test kapsamını açıkça bildir.

### Hızlı test komutları

PowerShell ile repo kökünde çalıştır. Yalnız ilgili test dosyasını seç.

~~~powershell
npx tsc --noEmit --pretty false
npx vitest run src/lib/targetRolls.test.ts src/lib/battleEvents.test.ts
npm run build
~~~

Emülatör için yerel Firebase CLI kullan. Kurulumda 8087 portu ve demo proje tanımlı olmalıdır. Üretim Firebase projesine test yazma.

~~~powershell
firebase emulators:start --only firestore --project demo-tracked-battles
~~~

Ayrı terminalde

~~~powershell
$env:BATTLE_TEST_EMULATOR='1'
npx vitest run tests/linked-combat.test.ts
npx playwright test --config playwright.demo-game.config.ts live-battle.spec.ts
~~~

Sadece sheet arayüzü değişmişse ilgili character-desk veya character-roster senaryosunu çalıştır. Son hedefe bağlı zar değişikliğinde 168 Vitest testi (bağlı savaş testi dahil), 4 Live Battle Playwright testi, TypeScript ve build geçti. Bu sayı gelecekte değişebilir. Kullanıcı onaylı oynanış kontrolü için bu sayıları tek başına yeterli sayma.

## Yeni sohbet için başlangıç prompt'u

~~~text
Inoraxium Wiki projemizde Gideon Blackwood (NEW) karakterinin otomasyonlarını action action test etmeye devam ediyoruz. Aynı repo ve canlı site üzerinde çalışıyoruz. Önce AGENTS.md, docs/blueprints/character-automation.md ve docs/blueprints/character-qa.md dosyalarını oku. Gerektiğinde bunların bağlantı verdiği battle tracker, aksiyon sözleşmesi ve 66 büyülük denetim belgelerine başvur.

Spell Shield ve Tools of Banishment düzeltildi ve canlıya yayınlandı. Sonuncusunda hedefe bağlı zar sistemi eklendi. Güncel oyun kuralları ve manuel kalan durumlar devir rehberinde. Ben şimdi Gideon'un sonraki actionlarını kendim oynayarak sana bulduğum sorunları tek tek anlatacağım. Sorunun kapsamına göre mevcut sheet verisini ve ilgili kodu incele, gerekiyorsa düzelt. Bütün karakterleri tekrar sıfırdan taşıma.

Gideon Blackwood (NEW) üzerinde çalış. Canlı oyun durumu ve orijinal sheet'ler korunsun. Kullanıcı dostu önizlemeler, kısa Battle Chat sonuçları, DM onaylı hedef etkileri, geri alma ve kaynak maliyetleri mevcut standartlara uysun. Gerekli, gerçekten belirsiz oyun kararı varsa bana sor. Küçük değişikliklerde ilgili testleri çalıştır ve her defasında bütün test paketini tekrarlayarak gereksiz zaman harcama. Paylaşılan mekanikte risk varsa uygun entegrasyon testlerini ekle. Gerekli canlı yayın ve sheet güncellemesini tamamla; yeni mekanikleri documentation'a da ekle.

İlk test bulgumu paylaşacağım. Ondan sonra ilgili action'a odaklanarak ilerleyelim.
~~~

## Aldric için ek kontroller

1. Talent → Ark Armatech → Scrap Contracts ya da Play → Talent içinde Geliri al eylemini Test Mode ile arka arkaya iki kez dene. Her basışta 2.000 Gold ve 5 Tinkers Tools, toplamda 4.000 Gold ve 10 Tinkers Tools eklenir. Rune Reading yalnız INT +3 verir. IMMORTAL WIS MOD +3 ve Yaşlanmaz sağlar. Savaş başında bir araç, bitiminde bir Material Kit eklenir.
2. Vindicator kaskının 1.080 zırhını bir kez say. Aerofall arka saldırı için iki kez %20 azaltır. Hakkı bitince 2 araçla tamir et. Yüksek Kontrol 1 Reaction karşılığında sonraki saldırıya +4 AC sağlar. Emergency Kiss düşme olayını bir kez engeller. River Lane ile yenile.
3. Can iksirlerinin yedi nadirliği stok sıfırken hazırlanamaz. Bir adet ekle, 1 AP ile hazırla, ücretsiz enjekte et. Stok bir azalır ve yeniden hazırlamak gerekir. Decay varken iyileşme hasara döner. Hazır can iksiri varken Downed sohbet uyarısını ve elle karar vermeyi kontrol et.
4. Şok Dalgası 15 Pressure altındayken çalışmaz. Tek atış 2 AP, basınç harcamaz. Sandevistan, ikinci ve üçüncü açılış zarları, Long Rest, Atölye geliştirmeleri, Obscura hasar kesintisi, D-02 ve F-04 Core istisnaları ayrıca kontrol edilir.
5. A.E.G.I.S. FRAME → Mühimmat üretimini mühimmat stoku sıfırken de dene. Her adet 2 araç. H-03 etkinken maksimum MAP yarıya iner, tracker üzerinden 1 MAP düşürünce ilk gerçek hasarın yarısı tekrar direnç düşmeden uygulanır. S-02 isabet zarı 18 üzerindeyse itme hatırlatır. E-03 sıradan ses kaydı ve yüksek ses ayrı seçeneklerdir.
