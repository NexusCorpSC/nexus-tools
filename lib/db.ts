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
  // Une connexion inutilisée est rendue au bout de cinq secondes. Court
  // exprès : `attachDatabasePool` garde l'instance éveillée (et facturée)
  // pendant ce délai après chaque lecture.
  maxIdleTimeMS: 5_000,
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

// Export a module-scoped MongoClient. By doing this in a
// separate module, the client can be shared across functions.
export default db;
