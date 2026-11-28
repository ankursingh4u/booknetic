export default {
  ssr: true,
  // Submissions happen inside Shopify's embedded admin iframe, so the browser's
  // Origin header on POSTs can be a Shopify host rather than our own — React
  // Router's CSRF check otherwise rejects every action with "Bad Request".
  allowedActionOrigins: ["booknetic.site", "admin.shopify.com", "*.myshopify.com", "*.spin.dev", "admin.myshopify.io", "admin.shop.dev"],
};
