import {createRoot} from 'react-dom/client'
import StorageDiagnostic from '../../components/game-runtime/StorageDiagnostic'

const ticket=document.getElementById('root')!.dataset.ticket!
createRoot(document.getElementById('root')!).render(<StorageDiagnostic origin="https://diagnostics.chibaskogames-play.fr" ticket={ticket}/>)
