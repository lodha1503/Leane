// `light` and `dark` colour the hero and product page: a fresh background that sets the
// wrapper off, and the wrapper's own dark side.
// Pack pictures and the facts printed on them, matched to products by name.
// Update this file when a pack changes. A photo link set in the admin takes priority.
const nutrition = [
    ["Energy", "220 kcal"],
    ["Protein", "20 g"],
    ["Carbohydrate", "20 g"],
    ["Total sugars", "2.6 g", true],
    ["Dietary fibre", "5 g"],
    ["Total fat", "8 g"],
    ["Saturated fat", "3 g", true],
    ["Sodium", "120 mg"]
];

export const PACKS = [
    {
        id: "chocolate-brownie",
        name: "Chocolate Brownie",
        match: /chocolate brownie/i,
        light: "#f6cfa8",
        dark: "#371b12",
        nutrition,
        ingredients: "Protein blend (whey protein, soy protein), almonds, oats, cocoa solids, peanut butter, cocoa butter, natural sweetener (stevia), brown rice crisps, fibre (chicory root), natural flavours, sea salt.",
        allergens: "Contains nuts, soy and milk. May contain traces of peanuts and sesame."
    },
    {
        id: "cookies-and-cream",
        name: "Cookies & Cream",
        match: /cookies (&|and) cream/i,
        light: "#cfdce8",
        dark: "#161717",
        nutrition,
        // The ingredient list isn't fully readable on the pack artwork, so it isn't shown.
        allergens: "Contains nuts, soy, milk and wheat. May contain traces of peanuts and sesame."
    },
    // Mock-ups made from the Chocolate Brownie photo, until these packs are photographed.
    // `protein` is printed on the picture: if the product's value changes, the site falls
    // back to a drawn wrapper. Add nutrition and allergens once they are known.
    { id: "peanut-butter-blast", name: "Peanut Butter Blast", match: /peanut butter blast/i, light: "#fbd277", dark: "#6b340b", protein: 21 },
    { id: "berry-blast", name: "Berry Blast", match: /berry blast/i, light: "#f8c3cf", dark: "#64122d", protein: 18 },
    { id: "coffee-mocha", name: "Coffee Mocha", match: /coffee mocha/i, light: "#cfdcc3", dark: "#41271a", protein: 22 },
    { id: "vanilla-almond", name: "Vanilla Almond", match: /vanilla almond/i, light: "#fbeaa9", dark: "#6f4c14", protein: 17 }
];

export const packFor = (name = "") => PACKS.find((p) => p.match.test(name));
export const packPhoto = (pack, small) => `/products/${pack.id}${small ? "-small" : ""}.webp`;
