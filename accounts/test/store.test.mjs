// The stores: the contract on memory always, and on Firestore when a project and a database are named.
import { storeContract } from './store-contract.mjs';
import { createFirestoreStore, createMemoryStore } from '../src/store.mjs';

const { ACCOUNTS_FIRESTORE_PROJECT: projectId, ACCOUNTS_FIRESTORE_DATABASE: databaseId } = process.env;

storeContract('memory store', createMemoryStore);
storeContract('Firestore store', () => createFirestoreStore({ projectId, databaseId }), {
  skip: !(projectId && databaseId) && 'ACCOUNTS_FIRESTORE_PROJECT and ACCOUNTS_FIRESTORE_DATABASE are not set',
});
