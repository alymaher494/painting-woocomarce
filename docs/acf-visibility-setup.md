# ACF Product Calculator - full import (no manual field creation)

`acf-product-calculator-complete.json` is the single source of truth. It contains
the whole `Product Calculator Settings` field group (26 data fields + 6 tabs),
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
4. Confirm the group shows **32 fields** and GraphQL name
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

ACF renders field instructions as HTML and collapses raw newlines, so the JSON
stores `<br>` between the languages. Arabic lines are wrapped in
`<span dir="rtl">...</span>` so they cannot pull the German/English text into an
RTL flow. When editing the field group in WP admin, the instructions textarea
will show `<br>` and `<span dir="rtl">` tags; that is expected. Do not replace
them with plain line breaks, or the languages will merge again on the product
edit screen.

The stored values stay `auto` / `show` / `hide`. The DE/AR/EN lines are there
to guide the editor in WP admin only; the storefront keeps the existing German
UI text unchanged.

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
| Mengen & Staffelpreise | `minQuantity`, `maxQuantity`, `hideStaffelpreise`, `priceTiers`, `isRestrictedQuantities`, `allowedQuantities` |
| Größen & Presets | `isPresetOnly`, `minWidth`, `minHeight`, `maxWidth`, `maxHeight`, `presets` |
| Material & Inhalte | `materials`, `specifications`, `serviceBadges` |
| Produkttyp | `isFixedDesign`, `hasGrommetsOption` |
| Sichtbarkeit der Bereiche | `sectionDimensions`, `sectionMaterials`, `sectionQuantity`, `sectionServices`, `sectionShipping`, `sectionUpload` |

Every field has `show_in_graphql: 1`; the group has
`graphql_field_name: productCalculatorSettings`.

## Quantity tiers, materials and size presets

`priceTiers`, `materials` and `presets` accept either JSON or a plain
one-line-per-row format. The client can paste readable lines directly into the
textarea.

**Staffelpreise / priceTiers** - `from-to | discount percent`:

```text
1-9 | 0
10-19 | 5
20-49 | 10
50-999 | 15
```

The discount is a percentage (`10` = 10% off). The tier is chosen by its `from`
value; the `to` value documents the range. Leave the field empty to keep the
legacy hardcoded ladder unchanged (`50` = 5%, `100` = 15%, `250` = 38%,
`500` = 55%).

**Materialliste / materials** - `name | description | factor`:

```text
Vinyl Weißmatt | Sehr haltbar | 1.0
Vinyl Hochglanz | Glänzend | 1.15
```

`factor 1.0` is the base price. JSON is still accepted for both fields, so data
imported before this change keeps working. Empty fields fall back to the
hardcoded data in `src/app/products/[slug]/page.tsx`.

**Standardgrößen / presets** - `name | description | width | height | price | tier prices`:

```text
A8 (5,2 × 7,4 cm) | Kompakt / Mini-Sticker | 5.2 | 7.4 | 10.00 | 10:10, 50:15, 100:20
A7 (7,4 × 10,5 cm) | Taschenformat / Flyer | 7.4 | 10.5 | 12.00 | 10:12, 50:20, 100:27
```

- `name`, `width` and `height` are required; a row without a name or positive
  width/height is skipped.
- `price` is the single-unit fallback price and may be empty or `0`.
- The last column is optional. It maps quantity to the total gross price for
  that quantity, e.g. `10:10` means 10 pieces cost 10.00 €. Separate entries
  with `;` or with a comma that is followed by the next `quantity:price` pair.
  This is what the restricted-quantity products such as
  "Aufkleber mit festen Auflagen" use, so the keys must match the quantities in
  `allowedQuantities`.
- Do not use `|` inside the name or description, and decimal commas are
  accepted (`5,2`).
- Leave the field empty to keep the hardcoded default sizes. JSON is still
  accepted, so existing preset data keeps working.

**Produkt-Spezifikationen / specifications** - one bullet per line:

```text
Preise inklusive 19% MwSt.
Druckfertiges Motiv pro Bestellung
Für Innen- und Außenbereich geeignet
Kratz- und UV-beständige Haftfolie
```

A JSON array of strings is still accepted. The section on the product page is
called "Produkt-Spezifikationen" as soon as this field has content. Leave it
empty to show the hardcoded "Druck-Checkliste" instead.

**Service-Badges / serviceBadges** - `title | description`:

```text
Kostenlose Datenprüfung | Unsere Experten prüfen jede Datei manuell.
Umweltfreundlich | Lösungsmittelfreie Farben und nachhaltige Folien.
CNC-Präzision | Modernste Laserschnitt-Technik für filigrane Formen.
```

These are the three cards below the configurator. They are per product: leave
the field empty to use the German default texts from the code, or fill it to
override them. JSON is still accepted.

## Product descriptions

The storefront reads the WooCommerce product description in this order:

1. `description` - the main "Produktbeschreibung" editor in WP admin.
2. `shortDescription` - the "Kurzbeschreibung" field, used when the main
   description is empty.
3. The hardcoded fallback text in the frontend code.

The single-product page shows the first 240 characters as plain text (HTML
tags are stripped). The product list and category pages use the same order,
falling back to their hardcoded German descriptions only when both WP fields
are empty.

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
