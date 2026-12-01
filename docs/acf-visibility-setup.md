# ACF Product Calculator - full import (no manual field creation)

`acf-product-calculator-complete.json` is the single source of truth. It contains
the whole `Product Calculator Settings` field group (29 data fields + tabs),
including the six section-visibility selects.

Importing it replaces the need to add any field by hand.

---

## Step 1 - Delete the existing field group

1. Go to **ACF -> Field Groups**.
2. Find **Product Calculator Settings**.
3. Choose **Delete** (not just Deactivate).

> Deleting the group removes the admin UI. It does **not** delete values already
> saved on products. The old meta remains in the database until overwritten.

## Step 2 - Import the complete file

1. Go to **ACF -> Tools** (in newer ACF: **Field Groups -> Import**).
2. Choose `acf-product-calculator-complete.json` from the repository root.
3. Click **Import**, then **Activate** the imported group if it is not active.
4. Confirm the group shows **30 fields** and GraphQL name
   `productCalculatorSettings`.

All six tabs use `placement: "left"`, so they render as a vertical sidebar
instead of a horizontal row of tabs.

Field labels and select choices are German only, so the dropdown stays clean.
Each field's instructions are split into three separate lines:

```text
DE: ...
AR: ...
EN: ...
```

The stored values stay `auto` / `show` / `hide`. On the storefront the German
UI text is unchanged; Arabic and English appear as two separate muted lines
under each label, with `dir="rtl"` scoped to the Arabic line only.

Do **not** import `acf-calculator-fields.json` - it is the old partial file and
has been removed from the repository.

## Step 3 - Clear the WPGraphQL schema cache

Go to **GraphQL -> Settings -> Clear Schema Cache** (and **Reset** if available).

Without this step the new fields are missing from the API, and the frontend keeps
using the hardcoded fallback data.

## Step 4 - Seed the data (recommended)

The new fields start empty. To make the six products editable from WordPress
instead of code:

1. **Snippets -> Add New**.
2. Copy everything **below** the opening `<?php` line from
   `scripts/seed-calculator-acf.php`.
3. Save and activate.
4. Open `https://YOUR-SITE.com/wp-admin/?seed_calculator_acf=1`.
5. Read the report, then **delete the snippet**.

The seeder only fills fields whose raw post meta is empty. Existing values such
as `maxQuantity = 20` are never overwritten.

If you want a completely clean start (erase the old meta too), ask for the wipe
snippet before running the seeder.

---

## What the file contains

| Tab | Fields |
|---|---|
| Preise & Einrichtung | `baseCm2Price`, `baseSetupFee`, `minNetPrice` |
| Mengen & Staffelpreise | `minQuantity`, `maxQuantity`, `hideStaffelpreise`, `isRestrictedQuantities`, `allowedQuantities` |
| Größen & Presets | `isPresetOnly`, `minWidth`, `minHeight`, `maxWidth`, `maxHeight`, `presets` |
| Material & Inhalte | `materials`, `specifications` |
| Produkttyp | `isFixedDesign`, `hasGrommetsOption` |
| Sichtbarkeit der Bereiche | `sectionDimensions`, `sectionMaterials`, `sectionQuantity`, `sectionServices`, `sectionShipping`, `sectionUpload` |

Every field has `show_in_graphql: 1`; the group has
`graphql_field_name: productCalculatorSettings`.

## Visibility rules

| Section | ACF field | `Automatisch` means |
|---|---|---|
| 1. Maße | `sectionDimensions` | always visible |
| 2. Material & Ausführung | `sectionMaterials` | visible only when the product is not a fixed design |
| 3. Bestellmenge & Staffelpreise | `sectionQuantity` | always visible |
| 4. Zusatzleistungen | `sectionServices` | visible only when the product is not a fixed design |
| 5. Versandoptionen | `sectionShipping` | visible only when the product is not a fixed design |
| 6. Druckdatei hochladen | `sectionUpload` | visible only when the product is not a fixed design |

`Immer anzeigen` and `Ausblenden` always override the automatic rule. Section
numbers are recalculated after any hidden section, and hiding the upload section
also removes the "file required" validation.

## Troubleshooting

| Symptom | Fix |
|---|---|
| New fields missing in GraphQL | Clear the WPGraphQL schema cache |
| Changes not visible on the site | The API response is cached for 60 seconds (ISR) |
| Values still come from code | The ACF field is empty - fill it in the product editor or run the seeder |
| Seeder says "product not found" | Check the product slug in WooCommerce |
| Import created a second group | Delete both groups, then import once |
