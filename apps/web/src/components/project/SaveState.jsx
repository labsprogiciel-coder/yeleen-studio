import '../../styles/chrome.css' // .sr-only
import '../../styles/project-kit.css'

/**
 * État de l'enregistrement d'une production, en haut du panneau (`aside` de ProjectPanel) : rien tant que tout va bien
 * (l'enregistrement est automatique, sans ligne « Enregistré ») ; seule une panne s'affiche. La zone lue par les lecteurs d'écran
 * (role="status", toujours présente) l'annonce une fois, d'après la dernière issue connue (`outcome` de useProduction), et se vide au
 * retour à la normale. Elle annonce aussi l'échec du chargement (le message du panneau n'est pas lu) ; vidée pendant un nouvel essai,
 * elle annonce de nouveau chaque échec. `loadFailed` : la phrase de cet échec (« Ton émission n’a pas pu être chargée. »).
 *
 * <SaveState load={prod.load} save={prod.save} error={prod.error} outcome={prod.outcome} loadFailed="Ta série n’a pas pu être chargée." />
 */
const failure = (error) => `Pas enregistré : ${error === 'unreachable' ? 'hors ligne' : error === 'account_blocked' ? 'compte bloqué' : 'réessaie plus tard'}`
export default function SaveState({ load, save, error, outcome, loadFailed = 'Ton émission n’a pas pu être chargée.' }) {
  const failed = load === 'ready' && save === 'error'
  const stable = load === 'failed' ? loadFailed : load === 'ready' && outcome?.state === 'error' ? failure(outcome.error) : ''
  return (
    <span className="pk-save" data-state={failed ? 'error' : save}>
      {failed && <span aria-hidden="true"><i /><span className="pk-save-t">{failure(error)}</span></span>}
      <span className="sr-only" role="status">{stable}</span>
    </span>
  )
}
