import './liveBattle.css';
import {createRoot} from 'react-dom/client';
import type {AskImmunity} from '../lib/statusImmunity';

export const askImmunity:AskImmunity=({target,status,reasons})=>new Promise(resolve=>{
  const dialog=document.createElement('dialog');
  dialog.className='battle-dialog';
  dialog.setAttribute('aria-label','Statü bağışıklığı');
  document.body.append(dialog);
  const root=createRoot(dialog);
  function finish(block?:boolean){
    dialog.close();
    root.unmount();
    dialog.remove();
    resolve(block);
  }
  dialog.oncancel=event=>{event.preventDefault();finish()};
  root.render(<>
    <header><h2>Statü bağışıklığı</h2></header>
    <div className="battle-dialog-body">
      <p><strong>{target}</strong> · {reasons.join(', ')} bağışıklığı var.</p>
      <p>“{status}” statüsü engellensin mi?</p>
      <small>Karar yalnızca bu statü için geçerli. Diğer etkiler ayrı hesaplanır.</small>
    </div>
    <footer>
      <button onClick={()=>finish()}>Vazgeç</button>
      <button onClick={()=>finish(false)}>Yine de uygula</button>
      <button className="battle-primary" onClick={()=>finish(true)}>Statüyü engelle</button>
    </footer>
  </>);
  dialog.showModal();
});
