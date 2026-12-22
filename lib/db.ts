// This approach is taken from https://github.com/vercel/next.js/tree/canary/examples/with-mongodb
import { attachDatabasePool } from "@vercel/functions";
import {
  MongoClient,
  type MongoClientOptions,
  ServerApiVersion,
} from "mongodb";

if (!process.env.MONGODB_URI) {
  throw new Error('Invalid/Missing environment variable: "MONGODB_URI"');
}

const uri = process.env.MONGODB_URI;
const options: MongoClientOptions = {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: false,
    deprecationErrors: true,
  },
  // Chaque instance de fonction tient son propre pool. Le pilote en ouvre
  // jusqu'à 100 par défaut : sous une rafale (un robot qui parcourt le lore),
  // les instances se multiplient et, ensemble, dépassent ce que le cluster
  // accepte — les connexions refusées ferment la topologie et les pages
  // répondent 500. Vingt connexions suffisent à une instance, qui sert ses
  // requêtes en concurrence sur le même pool (une fiche en lance une dizaine
  // à la fois, et le flux d'évènements en garde une).
  maxPoolSize: 20,
  // Pas de délai d'inactivité (0, la valeur du pilote). `attachDatabasePool`
  // garde l'instance éveillée, et facturée, `maxIdleTimeMS` + 200 ms après
  // chaque lecture : à 5 s (du 2026-11-29 au 2026-12-21), chaque page durait
  // 5,3 s au lieu de 0,3 s pour Vercel (mémoire des fonctions : 4,47 $ en
  // 17 jours). Une connexion coupée pendant que l'instance dort est retentée
  // par le pilote (lectures et écritures réessayables).
  maxIdleTimeMS: 0,
  // Sans serveur joignable, échouer vite plutôt que d'empiler des requêtes.
  serverSelectionTimeoutMS: 10_000,
  // Pool plein : mieux vaut servir en retard que répondre 500. La borne
  // n'est là que pour ne pas attendre sans fin.
  waitQueueTimeoutMS: 30_000,
};

let db: MongoClient;

if (process.env.NODE_ENV === "development") {
  // In development mode, use a global variable so that the value
  // is preserved across module reloads caused by HMR (Hot Module Replacement).
  const globalWithMongo = global as typeof globalThis & {
    _mongoClient?: MongoClient;
  };

  if (!globalWithMongo._mongoClient) {
    globalWithMongo._mongoClient = new MongoClient(uri, options);
  }
  db = globalWithMongo._mongoClient;
} else {
  // In production mode, it's best to not use a global variable.
  db = new MongoClient(uri, options);
  // Sur Vercel (Fluid), l'instance est suspendue entre deux requêtes : le
  // pilote ne peut alors plus fermer ses connexions inactives. Ceci garde
  // l'instance éveillée le temps de les rendre. Sans effet ailleurs.
  attachDatabasePool(db);
}

// Topologie fermée après un échec de connexion : le pilote (v6+, v7) ferme la
// topologie quand la première connexion échoue (délai de sélection du
// serveur, ETIMEDOUT, base saturée) mais la garde sur le client. Toutes les
// requêtes suivantes de l'instance répondent alors « Topology is closed »
// sans jamais retenter, et sous Fluid une instance vit des heures. On
// relance donc la connexion nous-mêmes, avec un délai croissant tant
// qu'elle échoue. Une fermeture voulue (`db.close()` des scripts) n'est pas
// relancée.
const RECONNECT_MIN_MS = 250;
const RECONNECT_MAX_MS = 30_000;

function keepReconnecting(client: MongoClient) {
  let closedOnPurpose = false;
  const close = client.close.bind(client);
  client.close = async (...args: Parameters<MongoClient["close"]>) => {
    closedOnPurpose = true;
    return close(...args);
  };

  let nextDelay = RECONNECT_MIN_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;

  client.on("topologyClosed", () => {
    if (closedOnPurpose || timer) return;
    // Le délai laisse aussi le pilote rendre son verrou de connexion : l'appel
    // qui a échoué le tient encore quand l'évènement arrive. Il double à
    // chaque échec (un échec referme la topologie, donc revient ici).
    const delay = nextDelay;
    nextDelay = Math.min(delay * 2, RECONNECT_MAX_MS);
    timer = setTimeout(() => {
      timer = undefined;
      if (closedOnPurpose) return;
      client.connect().then(
        () => {
          nextDelay = RECONNECT_MIN_MS;
        },
        (error: unknown) => {
          console.warn(
            `MongoDB : reconnexion échouée, nouvel essai dans ${nextDelay} ms`,
            error,
          );
        },
      );
    }, delay);
    // Ne pas retenir un script qui a fini son travail.
    timer.unref?.();
  });
}

const withReconnect = db as MongoClient & { _keepsReconnecting?: boolean };
// En développement le client survit aux rechargements du module : ne
// l'équiper qu'une fois.
if (!withReconnect._keepsReconnecting) {
  withReconnect._keepsReconnecting = true;
  keepReconnecting(db);
}

// Export a module-scoped MongoClient. By doing this in a
// separate module, the client can be shared across functions.
export default db;
