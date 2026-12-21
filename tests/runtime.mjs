// Node 22.15+; replace only Forge transports, never the ledger or classifier.
import { registerHooks } from 'node:module';
import { localSql } from './localSql.mjs';
export const sql = (globalThis.testDb = localSql());
export const resolvers = (globalThis.resolvers = {});
const adapters = {
  '@forge/sql': 'export default globalThis.testDb;',
  '@forge/api':
    'export const route = (strings,...parts) => String.raw({raw:strings},...parts); export default {asUser:()=>globalThis.jiraUser, asApp:()=>globalThis.jiraApp};',
  '@forge/llm': 'export const chat=async()=>{throw Error("offline")}, list=async()=>[];',
  '@forge/resolver':
    'export default class {define(k,v){globalThis.resolvers[k]=v} getDefinitions(){return globalThis.resolvers}}',
};
registerHooks({
  resolve(name, context, next) {
    if (Object.hasOwn(adapters, name))
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(adapters[name]) };
    return next(name, context);
  },
});
