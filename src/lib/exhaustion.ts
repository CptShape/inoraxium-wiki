import type {CharacterBar,CharacterData} from '../types/character';

export const fatigueText=[
  'Yorgunluk yok',
  'I • Combat ve Movement AP yarıya iner. Kısa dinlenme veya iyileştirme büyüsüyle geçer.',
  'II • Combat ve Movement AP 1 olur. Reaction yarıya iner. Uzun dinlenme veya seviye 3+ iyileştirme büyüsü gerekir.',
  'III • Baygın. İki uzun dinlenme, seviye 4+ iyileştirme büyüsü veya özel iksir gerekir.',
  'IV • Death save. Birkaç günlük seviye 4+ tedavi veya özel iksir sonrası DM temizler.'
];
export function fatigue(c:Pick<CharacterData,'bars'|'core'>){
  return c.core?Math.max(0,Math.min(4,Math.trunc(Number(c.bars?.find(b=>b.id==='bar_exhaustion')?.currentValue)||0))):0;
}
export function recover(bars:CharacterBar[],method:'short-rest'|'long-rest'|number){
  return bars.map(b=>{
    if(b.id!=='bar_exhaustion')return b;
    const n=Number(b.currentValue);
    if(n<=0||n>=4)return b;
    const rests=(b.recoveryRests||0)+1;
    if(typeof method==='number'?method<[0,1,3,4][n]:method==='short-rest'&&n>1)return b;
    if(n===3&&method==='long-rest'&&rests<2)return {...b,recoveryRests:rests};
    return {...b,currentValue:'0',recoveryRests:0};
  });
}
export function fatigueLimits(v:Record<string,number>,stage:number){
  if(!stage)return;
  for(const id of ['ap_combat','ap_movement','ap_reaction']){
    if(stage===1&&id==='ap_reaction')continue;
    v[id]=stage>=3?0:stage===2&&id!=='ap_reaction'?1:Math.max(0,Math.floor(v[id]/2));
  }
}
