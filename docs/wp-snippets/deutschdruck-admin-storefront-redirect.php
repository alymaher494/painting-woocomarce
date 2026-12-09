<?php
/**
 * Plugin Name: DEUTSCHDRUCK - Admin to Storefront
 * Description: Redirects Publish/Update/View actions in wp-admin to the headless storefront.
 * Version:     1.0.0
 * Author:      DEUTSCHDRUCK
 *
 * Install: copy this file to wp-content/mu-plugins/ (create the folder if needed).
 * Configure the storefront URL in wp-config.php:
 *
 *     define('DD_STOREFRONT_URL', 'https://painting-woocomarce.vercel.app');
 */

if (!defined('ABSPATH')) {
    exit;
}

/**
 * Storefront base URL (no trailing slash).
 */
function dd_storefront_url(): string
{
    $url = defined('DD_STOREFRONT_URL')
        ? DD_STOREFRONT_URL
        : 'https://painting-woocomarce.vercel.app';

    return untrailingslashit((string) apply_filters('dd_storefront_url', $url));
}

/**
 * Map a WordPress object to a storefront path.
 *
 * @param WP_Post|WP_Term $object
 */
function dd_storefront_path($object): ?string
{
    $path = null;

    if ($object instanceof WP_Post) {
        switch ($object->post_type) {
            case 'product':
                $path = '/products/' . $object->post_name;
                break;
            case 'post':
                $path = '/blog/' . $object->post_name;
                break;
            case 'page':
                $is_front_page = (int) get_option('page_on_front') === (int) $object->ID;
                $page_paths    = [
                    'home'        => '/',
                    'shop'        => '/products',
                    'cart'        => '/cart',
                    'checkout'    => '/checkout',
                    'my-account'  => '/dashboard',
                ];
                if ($is_front_page) {
                    $path = '/';
                } elseif (isset($page_paths[$object->post_name])) {
                    $path = $page_paths[$object->post_name];
                } else {
                    $path = '/' . $object->post_name;
                }
                break;
        }
    } elseif ($object instanceof WP_Term && $object->taxonomy === 'product_cat') {
        $path = '/categories/' . $object->slug;
    }

    return apply_filters('dd_storefront_path', $path, $object);
}

/**
 * 1. After Publish / Update, send the editor to the storefront page.
 *
 * Only the classic editor buttons (name="publish" / name="save") trigger this;
 * autosaves, quick edit, bulk edit and "Save Draft" keep the normal redirect.
 */
function dd_redirect_after_save($location, $post_id)
{
    if (wp_doing_ajax() || (defined('DOING_AUTOSAVE') && DOING_AUTOSAVE)) {
        return $location;
    }
    if (isset($_POST['bulk_edit']) || isset($_POST['_inline_edit'])) {
        return $location;
    }
    if (!isset($_POST['publish']) && !isset($_POST['save'])) {
        return $location;
    }

    $post = get_post($post_id);
    if (!$post || $post->post_status !== 'publish') {
        return $location;
    }

    $path = dd_storefront_path($post);

    return $path ? dd_storefront_url() . $path : $location;
}
add_filter('redirect_post_location', 'dd_redirect_after_save', 20, 2);

/**
 * 2. Make every View / permalink link inside wp-admin point at the storefront.
 *
 * These filters only run in wp-admin. REST, WP-CLI, cron and the public
 * WordPress front-end keep the original permalinks.
 */
function dd_admin_permalink($url, $post_id)
{
    if (!is_admin() || wp_doing_ajax() || (defined('REST_REQUEST') && REST_REQUEST)) {
        return $url;
    }

    $post = get_post($post_id);
    if (!$post || $post->post_status !== 'publish') {
        return $url;
    }

    $path = dd_storefront_path($post);

    return $path ? dd_storefront_url() . $path : $url;
}
add_filter('post_link', 'dd_admin_permalink', 20, 2);
add_filter('page_link', 'dd_admin_permalink', 20, 2);
add_filter('post_type_link', 'dd_admin_permalink', 20, 2);

/**
 * 3. Published posts: the Preview button opens the storefront page too.
 * Drafts keep the native WordPress preview because the storefront only
 * renders published items.
 */
function dd_preview_link($link, $post)
{
    if (!is_admin() || !($post instanceof WP_Post) || $post->post_status !== 'publish') {
        return $link;
    }

    $path = dd_storefront_path($post);

    return $path ? dd_storefront_url() . $path : $link;
}
add_filter('preview_post_link', 'dd_preview_link', 20, 2);

/**
 * 4. Replace the list-table "View" action for products, pages, posts and
 * product categories.
 */
function dd_row_actions($actions, $post)
{
    if (!isset($actions['view'])) {
        return $actions;
    }

    $path = dd_storefront_path($post);
    if (!$path) {
        return $actions;
    }

    $actions['view'] = sprintf(
        '<a href="%s" target="_blank" rel="noopener noreferrer">%s</a>',
        esc_url(dd_storefront_url() . $path),
        esc_html__('View')
    );

    return $actions;
}
add_filter('post_row_actions', 'dd_row_actions', 20, 2);
add_filter('page_row_actions', 'dd_row_actions', 20, 2);

function dd_term_row_actions($actions, $term)
{
    if (!isset($actions['view'])) {
        return $actions;
    }

    $path = dd_storefront_path($term);
    if (!$path) {
        return $actions;
    }

    $actions['view'] = sprintf(
        '<a href="%s" target="_blank" rel="noopener noreferrer">%s</a>',
        esc_url(dd_storefront_url() . $path),
        esc_html__('View')
    );

    return $actions;
}
add_filter('product_cat_row_actions', 'dd_term_row_actions', 20, 2);

/**
 * 5. Admin toolbar: "Visit Site" opens the storefront instead of the
 * WordPress theme.
 */
function dd_admin_bar_storefront($wp_admin_bar)
{
    $node = $wp_admin_bar->get_node('view-site');
    if (!$node) {
        return;
    }

    $node->href = dd_storefront_url();
    $wp_admin_bar->add_node($node);
}
add_action('admin_bar_menu', 'dd_admin_bar_storefront', 100);

/**
 * 6. Product categories: after saving a term, continue on its storefront page.
 *
 * The term form posts to edit-tags.php, which redirects back to the term list.
 * We remember the saved term for the current user and pick it up on the next
 * admin request.
 */
function dd_remember_saved_term($term_id, $tt_id, $taxonomy)
{
    if ($taxonomy !== 'product_cat' || wp_doing_ajax()) {
        return;
    }

    $term = get_term($term_id, $taxonomy);
    if ($term && !is_wp_error($term)) {
        set_transient('dd_saved_term_' . get_current_user_id(), $term->slug, 60);
    }
}
add_action('edited_term', 'dd_remember_saved_term', 10, 3);
add_action('created_term', 'dd_remember_saved_term', 10, 3);

function dd_redirect_after_term_save()
{
    if (!is_admin() || wp_doing_ajax() || !is_user_logged_in()) {
        return;
    }

    // Only act on the term-list screen the form redirects back to.
    if (($_GET['taxonomy'] ?? '') !== 'product_cat' || !isset($_GET['message'])) {
        return;
    }

    $key  = 'dd_saved_term_' . get_current_user_id();
    $slug = get_transient($key);
    if (!$slug) {
        return;
    }

    delete_transient($key);
    wp_safe_redirect(dd_storefront_url() . '/categories/' . rawurlencode($slug));
    exit;
}
add_action('admin_init', 'dd_redirect_after_term_save');
