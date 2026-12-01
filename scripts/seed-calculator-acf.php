<?php
/**
 * One-time migration: seed the Product Calculator ACF fields with the values
 * that are currently hardcoded in src/app/products/[slug]/page.tsx.
 *
 * HOW TO RUN (Code Snippets plugin)
 *   1. Snippets -> Add New.
 *   2. Paste everything BELOW the opening "<?php" line into the snippet body.
 *   3. Activate the snippet, then open:
 *        https://YOUR-SITE.com/wp-admin/?seed_calculator_acf=1
 *   4. Delete the snippet afterwards.
 *
 * SAFETY: only fields whose raw post meta is still empty are written.
 * Existing values (e.g. maxQuantity = 20) are never overwritten.
 */

add_action('admin_init', function () {
    if (!current_user_can('manage_options')) {
        return;
    }
    if (!isset($_GET['seed_calculator_acf'])) {
        return;
    }
    if (!function_exists('update_field')) {
        wp_die('ACF is not active - update_field() is missing.');
    }

    $data = array(
        'fertige-aufkleber-pizza-design' => array(
            'presets' => '[{"label":"Ø 10 cm","desc":"Kleine Ausführung","w":10,"h":10,"price":5},{"label":"Ø 20 cm","desc":"Mittlere Ausführung","w":20,"h":20,"price":10},{"label":"Ø 30 cm","desc":"Große Ausführung","w":30,"h":30,"price":18}]',
            'materials' => '[{"name":"Premium Haftpapier Weiß","desc":"Eco-friendly, vibrant prints","extraFactor":1},{"name":"Outdoor Vinyl Wetterfest","desc":"UV and rain protected coating","extraFactor":1.25}]',
            'specifications' => "Fertig gedruckte Aufkleber auf Premium-Haftpapier\nWetterfest & UV-geschützt (bei Outdoor-Vinyl)\nKonturgenau vorgestanzt für einfaches Abziehen\nSofort einsatzbereit für Ihr Business",
            'hideStaffelpreise' => 1,
        ),
        'outdoor-aufkleber-freie-grose' => array(
            'baseCm2Price' => 0.0035,
            'baseSetupFee' => 0,
            'minWidth' => 10,
            'minHeight' => 10,
            'maxWidth' => 150,
            'maxHeight' => 400,
            'minNetPrice' => 15,
            'minQuantity' => 1,
            'hideStaffelpreise' => 1,
            'materials' => '[{"name":"PVC Premium Vinyl Weißmatt","desc":"Very durable outdoor quality","extraFactor":1},{"name":"PVC Premium Vinyl Hochglanz","desc":"Glossy finish for extra colors","extraFactor":1.15}]',
        ),
        'premium-b2b-werbeposter' => array(
            'baseCm2Price' => 0.0025,
            'baseSetupFee' => 8,
            'isPresetOnly' => 1,
            'isFixedDesign' => 1,
            'hideStaffelpreise' => 1,
            'hasGrommetsOption' => 1,
            'minQuantity' => 1,
            'presets' => '[{"label":"25 x 25 cm","desc":"Kompakt","w":25,"h":25,"price":12.9},{"label":"30 x 30 cm","desc":"Standard","w":30,"h":30,"price":18.9},{"label":"50 x 50 cm","desc":"Groß","w":50,"h":50,"price":29.9}]',
            'materials' => '[{"name":"Affichenpapier 115g (Blueback)","desc":"Perfect for outdoor bill posting","extraFactor":1},{"name":"Premium Fotopapier 250g","desc":"Heavy stock with semigloss finish","extraFactor":1.45}]',
            'specifications' => "Hochwertiger Qualitätsdruck auf robustem Papier\nBrillante Farbwiedergabe & UV-Beständigkeit\nGebrauchsfertig geliefert – ideal für Innenräume\nVorgefertigte Abmessungen für schnelles Aufhängen",
        ),
        'aufkleber-mit-festen-auflagen' => array(
            'baseCm2Price' => 0.0035,
            'baseSetupFee' => 0,
            'isPresetOnly' => 1,
            'isRestrictedQuantities' => 1,
            'minQuantity' => 10,
            'allowedQuantities' => '10,50,100,200,500,1000',
            'presets' => '[{"label":"A8 (5,2 × 7,4 cm)","desc":"Kompakt / Mini-Sticker","w":5.2,"h":7.4,"price":10,"tierPrices":{"10":10,"50":15,"100":20,"200":25,"500":35,"1000":45}},{"label":"A7 (7,4 × 10,5 cm)","desc":"Taschenformat / Flyer","w":7.4,"h":10.5,"price":12,"tierPrices":{"10":12,"50":20,"100":27,"200":35,"500":45,"1000":60}},{"label":"A6 (10,5 × 14,8 cm)","desc":"Postkartenformat","w":10.5,"h":14.8,"price":15,"tierPrices":{"10":15,"50":25,"100":35,"200":45,"500":65,"1000":95}},{"label":"A5 (14,8 × 21 cm)","desc":"Großformat / Bogen","w":14.8,"h":21,"price":20,"tierPrices":{"10":20,"50":30,"100":45,"200":60,"500":95,"1000":140}}]',
            'materials' => '[{"name":"Weiße Haftfolie","desc":"Klassischer weißer Hintergrund, blickdicht & wetterfest","extraFactor":1},{"name":"Transparente Haftfolie","desc":"Durchsichtige Folie für rahmenlosen Look & Glasflächen","extraFactor":1.2}]',
            'specifications' => "Preise inklusive 19% MwSt.\nDruckfertiges Motiv pro Bestellung\nFür Innen- und Außenbereich geeignet\nKratz- und UV-beständige Haftfolie",
        ),
        'acrylglas-fine-art' => array(
            'baseCm2Price' => 0.012,
            'baseSetupFee' => 15,
            'materials' => '[{"name":"Acrylglas XT Hochglanz 4mm","desc":"Premium acrylic glass sheet","extraFactor":1},{"name":"Acrylglas XT Matte entspiegelt 4mm","desc":"Non-glare acrylic surface","extraFactor":1.25}]',
        ),
        'alu-dibond-butler-finish' => array(
            'baseCm2Price' => 0.009,
            'baseSetupFee' => 10,
            'materials' => '[{"name":"Alu-Dibond Weißmatt 3mm","desc":"Sturdy aluminum white core panel","extraFactor":1},{"name":"Butler Finish Silber gebürstet 3mm","desc":"Reflective brushed metal look","extraFactor":1.4}]',
        ),
    );

    $report = array();

    foreach ($data as $slug => $fields) {
        $product = get_page_by_path($slug, OBJECT, 'product');
        if (!$product) {
            $report[] = $slug . ': product not found';
            continue;
        }

        foreach ($fields as $name => $value) {
            $existing = get_post_meta($product->ID, $name, true);
            if ($existing === '' || $existing === null) {
                update_field('field_' . $name, $value, $product->ID);
                $report[] = $slug . '.' . $name . ': seeded';
            } else {
                $report[] = $slug . '.' . $name . ': kept existing';
            }
        }
    }

    wp_die(
        '<pre>' . esc_html(implode("\n", $report)) . '</pre>',
        'Calculator seed finished'
    );
});
