# WordPress admin → Storefront redirect

The storefront is a headless Next.js app. When an editor clicks **Publish**,
**Update**, **View** or **Preview** in wp-admin, the WordPress theme would
normally open. This snippet sends those actions to the matching storefront page
instead.

Source: [`docs/wp-snippets/deutschdruck-admin-storefront-redirect.php`](./wp-snippets/deutschdruck-admin-storefront-redirect.php)

---

## What it does

| Admin action | Goes to |
| --- | --- |
| Publish / Update a **product** | `https://<storefront>/products/<slug>` |
| Publish / Update a **page** | `https://<storefront>/<slug>` (front page → `/`) |
| Publish / Update a **post** | `https://<storefront>/blog/<slug>` |
| Save a **product category** | `https://<storefront>/categories/<slug>` |
| **View** links in list tables, submit box and preview (published items) | Same storefront URLs |
| Toolbar **Visit Site** | `https://<storefront>` |

Autosave, quick edit, bulk edit and **Save Draft** keep the normal WordPress
behaviour, so drafts are never sent to the storefront.

---

## Install

1. Connect to the WordPress site with FTP/File Manager.
2. Create `wp-content/mu-plugins/` if it does not exist.
3. Upload `deutschdruck-admin-storefront-redirect.php` into that folder.
4. Add the storefront URL to `wp-config.php` (above *That's all, stop editing!*):

```php
define('DD_STOREFRONT_URL', 'https://painting-woocomarce.vercel.app');
```

The default value already is `https://painting-woocomarce.vercel.app`; the
constant is only needed for a preview domain, a local frontend or a new domain.

No activation step is required: `mu-plugins` load automatically.

---

## Optional customisation

Change a single mapping with the `dd_storefront_path` filter:

```php
add_filter('dd_storefront_path', function ($path, $object) {
    // Example: send the "shop" page to the product overview.
    if ($object instanceof WP_Post && $object->post_name === 'shop') {
        return '/products';
    }
    return $path;
}, 10, 2);
```

Change the storefront URL from another plugin:

```php
add_filter('dd_storefront_url', fn () => 'https://staging.example.com');
```

---

## Notes

- The snippet targets the **classic editor** (`#publish` button). If the block
  editor is enabled later, the save redirect needs a small REST/JS addition;
  View links keep working either way.
- It only changes URLs inside `wp-admin`. The GraphQL API and the WordPress
  front-end keep their normal permalinks.
- If a page slug does not exist in the Next.js app, the redirect lands on a
  404. Use the `dd_storefront_path` filter above for exceptions.

---

## Related: storefront API endpoint

The Next.js app talks to WordPress through `src/lib/wordpress.ts`:

- `WORDPRESS_API_URL` (recommended, server-side variable) or the legacy
  `NEXT_PUBLIC_WORDPRESS_API_URL`.
- If the value points at a retired host, the app falls back to the current
  endpoint `https://delighted-mediumspringgreen-bat-67.hostingersite.com/graphql`.
- Browser requests go through the same-origin `/api/graphql` proxy, so CORS and
  a stale build-time value cannot break the homepage categories or the product
  pages.

After moving WordPress to a new domain, update the Vercel environment variable
and redeploy. Moving to a different WordPress install also means refreshing the
WooCommerce REST keys (`WC_CONSUMER_KEY`, `WC_CONSUMER_SECRET`) in Vercel.
