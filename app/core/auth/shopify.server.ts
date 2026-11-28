import "@shopify/shopify-app-react-router/adapters/node";
import { ApiVersion, AppDistribution, shopifyApp } from "@shopify/shopify-app-react-router/server";
import { getSessionTable, syncWorkspaceIdentity } from "../db/client.server";
import { readShopifyConfig } from "./config.server";
import { ShopifySessionStorage } from "./session-storage.server";

export const shopifyConfig = readShopifyConfig();

let sessionStorage: ShopifySessionStorage | undefined;
function getSessionStorage() {
  return sessionStorage ??= new ShopifySessionStorage(getSessionTable());
}

const shopify = shopifyApp({
  apiKey: shopifyConfig.apiKey,
  apiSecretKey: shopifyConfig.apiSecretKey,
  appUrl: shopifyConfig.appUrl,
  scopes: shopifyConfig.scopes,
  apiVersion: ApiVersion.July26,
  authPathPrefix: "/auth",
  distribution: AppDistribution.AppStore,
  sessionStorage: getSessionStorage(),
  hooks: { afterAuth: async ({ session }) => { await syncWorkspaceIdentity(session); } },
  future: { expiringOfflineAccessTokens: true },
});

export default shopify;
export const authenticate = shopify.authenticate;
export const login = shopify.login;
export const addDocumentResponseHeaders = shopify.addDocumentResponseHeaders;
export const unauthenticated = shopify.unauthenticated;
