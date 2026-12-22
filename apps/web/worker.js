/**
 * Worker du site (wrangler.jsonc à la racine). Les fichiers existants sont servis sans lui, et les navigations (Sec-Fetch-Mode:
 * navigate) vers une adresse inconnue reçoivent index.html sans lui non plus (mode « single-page-application »). Il n'est donc
 * appelé que pour une requête qui n'est pas une navigation et ne correspond à aucun fichier.
 *
 * /assets/… (fichiers à empreinte de Vite) : 404. Sans cela, un onglet ouvert avant un déploiement qui demande un ancien
 * fichier recevrait index.html en 200, que le navigateur ne peut pas exécuter comme script. Avec un 404 net, l'erreur est claire
 * et la page se recharge (lib/staleBuild.js).
 * Toute autre adresse : comportement habituel des fichiers statiques (index.html pour une route de l'application, par exemple
 * pour un robot qui n'envoie pas Sec-Fetch-Mode).
 */
export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url)
    if (pathname.startsWith('/assets/')) {
      return new Response('Not found', {
        status: 404,
        headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
      })
    }
    return env.ASSETS.fetch(request)
  },
}
