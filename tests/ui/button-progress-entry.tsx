import {createRoot} from 'react-dom/client';
import {useState} from 'react';
import {ActionLabel} from '../../src/components/action-label';
function Fixture(){
 const [pending,setPending]=useState(false);
 return <main className="rex-workspace" style={{padding:20}}>
   <div style={{display:'grid',gap:16,maxWidth:360}}>
     <button id="primary" className="btn btn--primary" aria-busy={pending} disabled={pending} onClick={()=>setPending(true)}><ActionLabel pending={pending} idle="Confirmar e emitir notas" busy="Preparando notas…"/></button>
     <button id="secondary" className="btn btn--secondary" aria-busy={pending} disabled={pending} onClick={()=>setPending(true)}><ActionLabel pending={pending} idle="Atualizar histórico" busy="Atualizando histórico…"/></button>
     <button id="login" className="btn btn--primary auth-submit" aria-busy={pending} disabled={pending} onClick={()=>setPending(true)}><ActionLabel pending={pending} idle="Entrar na minha conta" busy="Entrando…"/></button>
     <button id="reset" type="button" onClick={()=>setPending(false)}>Restaurar teste</button>
   </div>
 </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
