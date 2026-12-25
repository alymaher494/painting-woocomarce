import { postToWordpress } from "@/lib/wordpress";

async function fetchAPI(query: string, { variables }: { variables?: any } = {}) {
  // In the browser, go through the same-origin proxy so the storefront keeps
  // working even if the public WordPress URL was baked in incorrectly.
  if (typeof window !== "undefined") {
    try {
      const res = await fetch("/api/graphql", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, variables }),
      });

      const json = await res.json();
      if (json.errors) {
        return null;
      }
      return json.data;
    } catch (err) {
      console.warn("Headless API Fetch Error (WordPress connection bypassed):", err);
      return null;
    }
  }

  // Server components and route handlers always fetch fresh data so a change
  // saved in WordPress is visible on the storefront immediately.
  return postToWordpress(query, variables, { revalidate: 0 });
}

// 1. Fetch ACF Homepage slider settings
export async function getHomepageSettings() {
  const data = await fetchAPI(`
    query GetHomepageSettings {
      page(id: "home", idType: URI) {
        homepageSettings {
          heroTitle
          heroDescription
          heroSlides {
            nodes {
              mediaItemUrl
            }
          }
        }
      }
    }
  `);
  const settings = data?.page?.homepageSettings;
  if (!settings) {
    return null;
  }

  return {
    ...settings,
    heroSlides: settings.heroSlides?.nodes || null,
  };
}

// 2. Fetch WooCommerce Products list
export async function getWooProducts() {
  const data = await fetchAPI(`
    query GetWooProducts {
      products(first: 50) {
        nodes {
          id
          databaseId
          name
          slug
          description
          shortDescription
          image {
            sourceUrl
          }
          productCategories {
            nodes {
              name
              slug
            }
          }
          ... on ProductWithPricing {
            price
          }
        }
      }
    }
  `);
  return data?.products?.nodes || null;
}

// 3. Fetch WooCommerce Categories list
let wooCategoriesCache: { at: number; value: Promise<any[] | null> } | null = null;

async function fetchWooCategories() {
  const data = await fetchAPI(`
    query GetWooCategories {
      productCategories(first: 50) {
        nodes {
          id
          name
          slug
          description
          image {
            sourceUrl
          }
        }
      }
    }
  `);
  return data?.productCategories?.nodes?.filter((c: any) => c.slug !== "uncategorized") || null;
}

export async function getWooCategories() {
  // Homepage and header both ask for the categories; in the browser they share
  // one request for 30 seconds instead of hitting WordPress twice.
  if (typeof window === "undefined") {
    return fetchWooCategories();
  }

  const now = Date.now();
  if (wooCategoriesCache && now - wooCategoriesCache.at < 30_000) {
    return wooCategoriesCache.value;
  }

  const value = fetchWooCategories();
  wooCategoriesCache = { at: now, value };
  return value;
}

// 4. Fetch single WooCommerce Category by slug
export async function getWooCategoryBySlug(slug: string) {
  const data = await fetchAPI(`
    query GetCategoryBySlug($slug: [String]) {
      productCategories(where: { slug: $slug }) {
        nodes {
          id
          name
          slug
          description
          image {
            sourceUrl
          }
        }
      }
    }
  `, { variables: { slug: [slug] } });
  return data?.productCategories?.nodes?.[0] || null;
}

// 5. Fetch WooCommerce Products filtered by category slug
export async function getWooProductsByCategory(categorySlug: string) {
  const data = await fetchAPI(`
    query GetProductsByCategory($category: String!) {
      products(first: 20, where: { category: $category }) {
        nodes {
          id
          databaseId
          name
          slug
          description
          shortDescription
          image {
            sourceUrl
          }
          ... on ProductWithPricing {
            price
          }
        }
      }
    }
  `, { variables: { category: categorySlug } });
  return data?.products?.nodes || null;
}

// Shared product fields for the single-product query.
const PRODUCT_FIELDS = `
  id
  databaseId
  name
  slug
  type
  description
  shortDescription
  image {
    sourceUrl
  }
  productCategories {
    nodes {
      name
      slug
    }
  }
  metaData {
    key
    value
  }
  ... on ProductWithAttributes {
    attributes(first: 50) {
      nodes {
        name
        label
        options
      }
    }
  }
`;

// ACF fields exposed by the "WPGraphQL for ACF" plugin for the
// "Product Calculator Settings" field group (group_product_calculator_settings).
// These are typed (numbers/booleans) and are the authoritative source for
// calculator settings. `metaData` is kept as a fallback because older
// installations only expose the raw post meta.
const PRODUCT_CALCULATOR_FIELDS = `
  productCalculatorSettings {
    baseCm2Price
    baseSetupFee
    isPresetOnly
    isFixedDesign
    hideStaffelpreise
    minWidth
    minHeight
    maxWidth
    maxHeight
    minNetPrice
    minQuantity
    maxQuantity
    hasGrommetsOption
    isRestrictedQuantities
    allowedQuantities
    specifications
    presets
    materials
  }
`;

// Optional visibility switches. Kept in a separate selection set so the
// frontend still works on sites where these ACF fields have not been added yet
// (GraphQL rejects the whole query when one selected field is unknown).
const PRODUCT_SECTION_FIELDS = `
  productCalculatorSettings {
    sectionDimensions
    sectionMaterials
    sectionQuantity
    sectionServices
    sectionShipping
    sectionUpload
  }
`;

// Optional client-editable quantity tiers. Kept separate for the same reason:
// a site that has not imported the new ACF field must keep working without
// losing the rest of the calculator settings.
const PRODUCT_PRICE_TIER_FIELDS = `
  productCalculatorSettings {
    priceTiers
  }
`;

// Optional client-editable service badges (the three cards under the
// configurator). Kept separate so a site that has not imported the new ACF
// field still keeps all other calculator settings.
const PRODUCT_SERVICE_BADGE_FIELDS = `
  productCalculatorSettings {
    serviceBadges
  }
`;

function getProductBySlugQuery({
  includeAcf,
  includeSections,
  includePriceTiers,
  includeServiceBadges,
}: {
  includeAcf: boolean;
  includeSections: boolean;
  includePriceTiers: boolean;
  includeServiceBadges: boolean;
}) {
  return `
    query GetProductBySlug($slug: ID!) {
      product(id: $slug, idType: SLUG) {
        ${PRODUCT_FIELDS}
        ${includeAcf ? PRODUCT_CALCULATOR_FIELDS : ""}
        ${includeAcf && includeSections ? PRODUCT_SECTION_FIELDS : ""}
        ${includeAcf && includePriceTiers ? PRODUCT_PRICE_TIER_FIELDS : ""}
        ${includeAcf && includeServiceBadges ? PRODUCT_SERVICE_BADGE_FIELDS : ""}
      }
    }
  `;
}

// 6. Fetch single WooCommerce Product by slug with metadata and ACF settings
export async function getWooProductBySlug(slug: string) {
  const data = await fetchAPI(
    getProductBySlugQuery({
      includeAcf: true,
      includeSections: true,
      includePriceTiers: true,
      includeServiceBadges: true,
    }),
    {
      variables: { slug },
    }
  );
  if (data?.product) {
    return data.product;
  }

  // The service badges field may not be registered yet.
  const badgeData = await fetchAPI(
    getProductBySlugQuery({
      includeAcf: true,
      includeSections: true,
      includePriceTiers: true,
      includeServiceBadges: false,
    }),
    {
      variables: { slug },
    }
  );
  if (badgeData?.product) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        `[product-configurator] serviceBadges is missing for "${slug}". ` +
          "Using the German default service badges. Add the serviceBadges field in ACF and clear the WPGraphQL schema cache."
      );
    }
    return badgeData.product;
  }

  // The client-editable price tiers may not be registered yet.
  const tierData = await fetchAPI(
    getProductBySlugQuery({
      includeAcf: true,
      includeSections: true,
      includePriceTiers: false,
      includeServiceBadges: false,
    }),
    {
      variables: { slug },
    }
  );
  if (tierData?.product) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        `[product-configurator] priceTiers is missing for "${slug}". ` +
          "Falling back to the legacy hardcoded quantity tiers. Add the priceTiers field in ACF and clear the WPGraphQL schema cache."
      );
    }
    return tierData.product;
  }

  // The section visibility fields may not be registered yet.
  const acfData = await fetchAPI(
    getProductBySlugQuery({
      includeAcf: true,
      includeSections: false,
      includePriceTiers: false,
      includeServiceBadges: false,
    }),
    {
      variables: { slug },
    }
  );
  if (acfData?.product) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        `[product-configurator] Section visibility fields are missing for "${slug}". ` +
          'Every section falls back to "auto". Add the section* fields in ACF and clear the WPGraphQL schema cache.'
      );
    }
    return acfData.product;
  }

  // Retry without the ACF field group. If the "WPGraphQL for ACF" field group
  // is not registered yet, the whole query would fail and every product page
  // would silently fall back to hardcoded data.
  const legacyData = await fetchAPI(
    getProductBySlugQuery({
      includeAcf: false,
      includeSections: false,
      includePriceTiers: false,
      includeServiceBadges: false,
    }),
    {
      variables: { slug },
    }
  );
  if (legacyData?.product) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        `[product-configurator] "productCalculatorSettings" is not exposed for "${slug}". ` +
          "Falling back to raw metaData. Check the WPGraphQL for ACF field group configuration."
      );
    }
    return legacyData.product;
  }

  return null;
}

// Clothing products (T-shirts, hoodies, sweatshirts) are WooCommerce variable
// products. WPGraphQL caps connections at 100 nodes, so the variations are
// collected page by page. Only called for VARIABLE products.
const PRODUCT_VARIATIONS_QUERY = `
  query GetProductVariations($slug: ID!, $after: String) {
    product(id: $slug, idType: SLUG) {
      ... on ProductWithVariations {
        variations(first: 100, after: $after) {
          pageInfo {
            hasNextPage
            endCursor
          }
          nodes {
            databaseId
            price
            regularPrice
            stockStatus
            image {
              sourceUrl
            }
            attributes {
              nodes {
                name
                value
              }
            }
          }
        }
      }
    }
  }
`;

export async function getProductVariations(slug: string) {
  const collected: any[] = [];
  let after: string | null = null;

  for (let page = 0; page < 20; page++) {
    const data = await fetchAPI(PRODUCT_VARIATIONS_QUERY, {
      variables: { slug, after },
    });
    const connection = data?.product?.variations;
    if (!connection?.nodes?.length) break;
    collected.push(...connection.nodes);
    if (!connection.pageInfo?.hasNextPage) break;
    after = connection.pageInfo.endCursor;
  }

  return collected;
}

// Safe, standalone fetch for product gallery images.
// Uses its own query so a missing `galleryImages` field in WPGraphQL cannot
// break the main product query. Returns [] on any error or missing field.
export async function getProductGalleryImages(slug: string): Promise<string[]> {
  try {
    const data = await fetchAPI(
      `
        query GetProductGallery($slug: ID!) {
          product(id: $slug, idType: SLUG) {
            galleryImages {
              nodes {
                sourceUrl
              }
            }
          }
        }
      `,
      { variables: { slug } }
    );
    const nodes = data?.product?.galleryImages?.nodes;
    if (Array.isArray(nodes)) {
      return nodes
        .map((g: any) => g?.sourceUrl)
        .filter(Boolean);
    }
    return [];
  } catch {
    // galleryImages not registered in WPGraphQL schema or other error
    return [];
  }
}
