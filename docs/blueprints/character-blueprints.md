# Codex ile Inoraxium karakteri oluşturma

Bu dosya yeni karakterin şablonunu ve puanlarını kapsar. Büyü, eşya, savaş başlangıcı ve reroll için depodaki [otomasyon rehberini](character-automation.md) ve [aksiyon sözleşmesini](action-blueprints.md) kullan. Mevcut bir karakteri güncellerken yeni karakter içe aktarımı yapma.

Bu dosyayı ve Characters → Import character JSON → Template stats üzerinden indirdiğin şablon dosyasını Codex'e ver. Sonra karakteri tarif et. Örneğin şablon olarak **Base Character** seçebilirsin.

## Zorunlu soru-cevap

1. Kullanıcının tarifini, daha önce verdiği cevapları ve şablonun ana niteliklerini oku. Aşağıdaki bilgilerden eksik veya çelişkili olanları kullanıcıya sor. Her turda en fazla üç kısa, numaralı soru sor. Bilinen bilgiyi tekrar sorma.
2. Gerekli bilgiler kesinleşene kadar cevap bekle. JSON, kod çiti veya taslak dosya üretme. Kullanıcı bir karar için açıkça “sen seç” derse yalnızca o kararı ona uygun şekilde ver.
3. Şablon yoksa hangi şablonun seçileceğini ve o şablonun **Template stats** çıktısını iste. Şablonun ana nitelik adlarını, ID'lerini ve başlangıç değerlerini buradan al. Bilinmeyen ID ya da ana nitelik oluşturma. Aynı ad birden çok ID'ye karşılık geliyorsa hangisinin kastedildiğini sor.
4. Puan bütçesini hesapla, dağılımı topla ve tutarları kullanıcıya göster. Kalan puan varsa dağıtmak isteyip istemediğini sor. Bütçe aşılırsa kaç puan aşıldığını söyle, düzeltme veya açık istisna onayı iste. “Evet, eminim” yeterli onaydır. Kullanıcı gerekçe verirse JSON'a `overspendReason` olarak ekle. İçe aktarırken site de aşımı gösterir ve ayrı bir onay ister.
5. Bütün kararlar netleşince tek bir geçerli JSON nesnesi ver. Bir dosya oluşturabiliyorsan UTF-8 `karakter.json` olarak kaydet. Yalnız JSON yanıtı veriyorsan kod çiti ve yorum kullanma.

## Kesinleşmesi gereken bilgiler

| Bilgi | Kural |
| --- | --- |
| Şablon | Karakter listesindeki tam adı ve **Template stats** çıktısı. |
| Ad, ırk ve sınıf | Kullanıcının yazdığı adları koru. Sınıfsız bir karakter için sınıfsız olduğunu açıkça doğrula. |
| Yaş | Metin olarak yaz. Kullanıcının açıkça belirttiği “Bilinmiyor” gibi yanıt geçerlidir. |
| Alignment | Lawful Good, Neutral Good, Chaotic Good, Lawful Neutral, True Neutral, Chaotic Neutral, Lawful Evil, Neutral Evil, Chaotic Evil veya Unaligned. |
| Kategori | Player Characters için `player`, NPC için `npc`, Monster için `monster`. |
| Seviye | En az 1 olan tam sayı. |
| Ana nitelik puanları | Uygun sayısal ana niteliklerin adları ve her birine eklenecek puan. Kullanıcının verdiği sayıların nihai değer mi, eklenecek puan mı olduğunu ayırt et. Nihai değer verdiyse şablon başlangıcını çıkar. Negatif fark varsa kullanıcıya sor. |
| Geçmiş | İsteğe bağlı. Kullanıcı verirse `backstory` alanına yaz. |

## Puan hesabı

- **Bütçe = 9 + (seviye − 1) × 3.** Seviye 1 için 9, seviye 2 için 12 ve seviye 10 için 36 puan.
- `points` dizisindeki her kayıt şablondaki bir sayısal ana niteliğe eklenecek **pozitif tam sayı** puanı içerir. Sıfır eklenen nitelik için satır çıkarma. Formülle hesaplanan niteliklere puan verme.
- Her ID bir kez kullanılabilir. Örneğin şablonda Strength 2 ise hedef Strength 8 için `amount` 6 olur.
- Örnek soru. “Seviye 10 bütçesi 36 puan. Verdiğin dağılım 39 ediyor. 3 puan azaltalım mı, yoksa bu karakteri 3 ek puanla mı oluşturalım?”

## İçe aktarım sözleşmesi

- Üst düzey alanlar `schema`, `version`, `template`, `name`, `race`, `className`, `age`, `alignment`, `category`, `level`, `points` ve isteğe bağlı `backstory` ile `overspendReason`.
- İçe aktarıcı ana nitelik değişikliklerini ve puan toplamını kaydetmeden önce gösterir. Bars, Attributes, Inventory, Spells, Statuses ve ilgili ayarlar seçili şablondan mevcut kopyalama davranışıyla devralınır. Yeni karakter içe aktaran kullanıcıya ait ve private olarak oluşturulur. Erişim listesi boş başlar.
- Büyü ve eşya eklemek için ayrı **[action-blueprints.md](./action-blueprints.md)** sözleşmesini kullan. Karakter JSON'una bar, eşya, büyü, statü, erişim bilgisi veya serbest şema alanları ekleme.

Aşağıdaki ID'ler örnektir. Gerçek JSON için seçilen şablonun ID'lerini kullan.

```json
{
  "schema": "inoraxium-character-blueprint",
  "version": 1,
  "template": "Base Character",
  "name": "Yel Koral",
  "race": "Human",
  "className": "Vanguard",
  "age": "27",
  "alignment": "Neutral Good",
  "category": "player",
  "level": 1,
  "points": [
    { "attributeId": "strength", "amount": 5 },
    { "attributeId": "dexterity", "amount": 4 }
  ]
}
```
