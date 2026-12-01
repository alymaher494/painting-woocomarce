# ACF Section Visibility Setup

This guide adds six per-section visibility switches to the product calculator
and migrates the hardcoded product data into WordPress.

After this setup the editor can decide, for every product, whether each
calculator section is shown:

| Section | ACF field | `Automatisch` means |
|---|---|---|
| 1. Maße | `sectionDimensions` | always visible |
| 2. Material & Ausführung | `sectionMaterials` | visible only when the product is not a fixed design |
| 3. Bestellmenge & Staffelpreise | `sectionQuantity` | always visible |
| 4. Zusatzleistungen | `sectionServices` | visible only when the product is not a fixed design |
| 5. Versandoptionen | `sectionShipping` | visible only when the product is not a fixed design |
| 6. Druckdatei hochladen | `sectionUpload` | visible only when the product is not a fixed design |

`Immer anzeigen` and `Ausblenden` always override the automatic rule, so
nothing changes for existing products until an editor makes a choice.

---

## Step 1 - Add the six fields in WordPress

Open **Products -> Product Calculator Settings** (ACF field group
`group_product_calculator_settings`) and add a new **Tab** field:

- Label: `Sichtbarkeit der Bereiche`

Inside that tab add six **Select** fields with exactly these settings:

| Label | Name | Choices | Default |
|---|---|---|---|
| 1. Maße anzeigen | `sectionDimensions` | `auto : Automatisch`, `show : Immer anzeigen`, `hide : Ausblenden` | `auto` |
| 2. Material anzeigen | `sectionMaterials` | same | `auto` |
| 3. Menge anzeigen | `sectionQuantity` | same | `auto` |
| 4. Zusatzleistungen anzeigen | `sectionServices` | same | `auto` |
| 5. Versandoptionen anzeigen | `sectionShipping` | same | `auto` |
| 6. Datei-Upload anzeigen | `sectionUpload` | same | `auto` |

Select settings:

- Allow Null: **No**
- Multiple: **No**
- Stylized UI: **Yes**
- Return Format: **Value**

> The updated `acf-calculator-fields.json` in the repository root contains the
> same fields and can be used as a reference. Importing it into a site that
> already has the group can create a duplicate group, so adding the six fields
> manually is the safe path.

## Step 2 - Clear the WPGraphQL schema cache

Go to **GraphQL -> Settings** and click **Clear Schema Cache**.

Without this step the new fields are missing from the API and the frontend
keeps using the old behaviour.

## Step 3 - Seed the existing product data

Makes the six products editable from WordPress (presets, materials,
specifications and the missing prices).

1. Open **Snippets -> Add New**.
2. Copy everything **below** the opening `<?php` line from
   `scripts/seed-calculator-acf.php` into the snippet body.
3. Activate the snippet.
4. Open `https://YOUR-SITE.com/wp-admin/?seed_calculator_acf=1`
5. Check the report, then **delete the snippet**.

The script only fills fields whose raw post meta is still empty. Existing
values such as `maxQuantity = 20` are never overwritten.

## Step 4 - Optional per-product overrides

The automatic rules already hide the material, service, shipping and upload
sections for fixed-design products (for example Fertige Aufkleber). Nothing has
to be changed after the seed.

If a fixed-design product should still offer material choices (for example the
B2B poster), set **2. Material anzeigen** to `Immer anzeigen` in that product.
The same works in reverse for every other section.

---

## How the frontend resolves the settings

```
explicit "show"  -> visible
explicit "hide"  -> hidden
"auto" or empty  -> historical behaviour (table above)
```

Section numbers are recalculated from the visible sections, so hiding a section
never leaves a gap (`1., 2., 3. ...`).

Hiding the upload section also removes the "file required" validation, so the
customer can add the product to the cart without uploading a file.

## Troubleshooting

| Symptom | Fix |
|---|---|
| New fields missing in GraphQL | Clear the WPGraphQL schema cache |
| Changes not visible on the site | The API response is cached for 60 seconds (ISR) |
| Values still come from code | The ACF field is empty - fill it in the product editor |
| Seeder says "product not found" | Check the product slug in WooCommerce |
