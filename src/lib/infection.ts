import type { EventTemplate, TemplateOp } from './battleEventSchema';

export function infectionEvent(parts: number[], sourceLevel: number): EventTemplate[] {
  if(parts.length!==3||new Set(parts).size!==3||parts.some(i=>!Number.isInteger(i)||i<0||i>9))throw Error('Üç farklı geçerli karışım etkisi seç.');
  const level = Math.max(1, Math.floor(sourceLevel || 1));
  const status = (name: string, tags: string[], description: string, rounds?: number): TemplateOp => ({
    kind: 'status', status: {name, tags: ['Infection', ...tags], description, rounds}
  });
  const periodic = status('Enfeksiyon · Zehir', ['Poison','Debuff'], 'Tur başında zehir hasarı.', 2);
  periodic.status!.turnDamage = level * 10;
  const effects: TemplateOp[] = [
    {kind:'damage',type:'Poison',amount:20*level},
    status('Decay',['Decay','Debuff'],'HP iyileştirmesi aynı miktarda hasara dönüşür.'),
    status('Hareket kısıtlaması',['Reduced Movement','Debuff'],'Maksimum MAP −2.'),
    status('Duvar arkası görüş bağlantısı',['Infection Vision Link'],'Büyüyü kullanan hedefi iki tur duvar arkasından görebilir.',2),
    status('Darkvision kaybı',['No Darkvision','Vision','Debuff'],'Darkvision savaş boyunca devre dışı.'),
    status('Görüş bozukluğu',['Blurred Vision','Vision','Debuff'],'Menzilli saldırı ve Perception zarlarına −1.'),
    periodic,
    status('Güçsüzlük',['Strength Weakness','Physical','Debuff'],'STR zarlarına −1.'),
    status('Ağrı',['Pain','Debuff'],'Tur başı CON 11+; başarısızsa tur atlanır.'),
    status('Zırh erimesi',['Armor Corrosion','Debuff'],'Cüce metali hariç, zırh iki kat hasar alır.'),
  ];
  // Apply all lasting debuffs first so the immediate hit also respects the chosen armor effect.
  return [{label:'Karışım hedefi',limit:1,effects:parts.slice().sort((a,b)=>(a===0?1:0)-(b===0?1:0)).map(i=>effects[i])}];
}
