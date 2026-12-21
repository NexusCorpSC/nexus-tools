import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    mongoUri: string;
  }
}

/**
 * Un vrai MongoDB jetable, en ensemble de réplicas pour avoir les transactions
 * comme en production. Le binaire est téléchargé au premier lancement.
 */
export default async function setup(project: TestProject) {
  const server = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  project.provide("mongoUri", server.getUri());
  return async () => {
    await server.stop();
  };
}
