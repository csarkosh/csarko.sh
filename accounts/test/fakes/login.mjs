/**
 * login.mjs: a stand-in for the login that the database's client asks for, also where it talks to a
 * server on this computer, so that no test asks Google for one. A test's program imports it first.
 */

import { createRequire } from 'node:module';

const { GoogleAuth, PassThroughClient } = createRequire(import.meta.url)('google-auth-library');
const login = new PassThroughClient();
GoogleAuth.prototype.getClient = async () => login;
GoogleAuth.prototype.getRequestHeaders = async () => login.getRequestHeaders();
GoogleAuth.prototype.getUniverseDomain = async () => 'googleapis.com';
