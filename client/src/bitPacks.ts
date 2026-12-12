// BIT starter packs + manifest text parser, ported verbatim from the
// approved BIT demo (hit-for-business-inventory-rounds-demo) so the
// merged app seeds exactly the packs the user signed off on.
//
// Pack item tuple: [name, category, zone, stock (expected book
// count), unit, par, orderUpTo, supplier, sku, tags]. orderUpTo is
// kept in the data for parity with the demo; the order email's
// suggested quantity follows the merged app's rule (par - on hand,
// rounded up to whole packs via each item's pack size).

export interface BitPack {
  defaultName: string;
  zones: string[];
  zoneOptions: string[];
  freezers: string[];
  colors: Record<string, string>;
  items: [
    name: string,
    category: string,
    zone: string,
    stock: number,
    unit: string,
    par: number,
    orderUpTo: number,
    supplier: string,
    sku: string,
    tags: string[],
  ][];
}

// Category colours follow the ONE unified palette (Scheme D,
// Alpha 0.55): six capped, muted slots shared with the household
// side. These hexes are the household-baseline slot colours; at
// render time BitApp maps each category to its palette slot token
// (theme.css --cat-N-dot), which .bit-scope hue-shifts to blue.
export const FALLBACK_COLORS = ["#538d66", "#a18449", "#5d7d9d", "#b0614f", "#876da1", "#478a81"];

const PACKS = {
  "Ice Cream Shop": {
    defaultName: "The Scoop Shop",
    zones: ["Scoop Station", "Front Counter", "Freezer Room", "Dry Storage"],
    zoneOptions: ["Scoop Station", "Front Counter", "Freezer Room", "Dry Storage", "Walk-in Fridge", "Back Room", "Patio Stand"],
    freezers: ["Dipping Cabinet", "Freezer Room"],
    colors: {
      "Ice Cream Tubs & Flavours": "#538d66",
      "Cones & Wafers": "#a18449",
      "Toppings & Sauces": "#5d7d9d",
      "Dairy & Ingredients": "#b0614f",
      "Cups, Spoons & Packaging": "#876da1",
      "Cleaning & Sanitation": "#478a81"
    },
    items: [
      ["Vanilla Bean — 11 L tub", "Ice Cream Tubs & Flavours", "Freezer Room", 4, "11 L tubs", 3, 8, "Scoop Wholesale Co.", "SW-VB-11", ["Gluten-free"]],
      ["Chocolate Fudge — 11 L tub", "Ice Cream Tubs & Flavours", "Freezer Room", 3, "11 L tubs", 3, 8, "Scoop Wholesale Co.", "SW-CF-11", ["Gluten-free"]],
      ["Strawberry — 11 L tub", "Ice Cream Tubs & Flavours", "Freezer Room", 2, "11 L tubs", 3, 8, "Scoop Wholesale Co.", "SW-ST-11", ["Gluten-free"]],
      ["Mint Chocolate Chip — 11 L tub", "Ice Cream Tubs & Flavours", "Freezer Room", 5, "11 L tubs", 3, 8, "Scoop Wholesale Co.", "SW-MC-11", []],
      ["Pistachio — 11 L tub", "Ice Cream Tubs & Flavours", "Freezer Room", 1, "11 L tubs", 2, 6, "Scoop Wholesale Co.", "SW-PI-11", ["Contains nuts"]],
      ["Peanut Butter Swirl — 11 L tub", "Ice Cream Tubs & Flavours", "Freezer Room", 2, "11 L tubs", 2, 6, "Scoop Wholesale Co.", "SW-PB-11", ["Contains nuts"]],
      ["Cookies & Cream — 11 L tub", "Ice Cream Tubs & Flavours", "Freezer Room", 4, "11 L tubs", 3, 8, "Scoop Wholesale Co.", "SW-CC-11", ["Contains gluten"]],
      ["Mango Sorbet — 11 L tub", "Ice Cream Tubs & Flavours", "Freezer Room", 3, "11 L tubs", 2, 6, "Scoop Wholesale Co.", "SW-MS-11", ["Dairy-free", "Gluten-free"]],
      ["Salted Caramel — 11 L tub", "Ice Cream Tubs & Flavours", "Freezer Room", 2, "11 L tubs", 2, 6, "Scoop Wholesale Co.", "SW-SC-11", ["Seasonal"]],
      ["Pumpkin Spice — 11 L tub", "Ice Cream Tubs & Flavours", "Freezer Room", 1, "11 L tubs", 2, 5, "Scoop Wholesale Co.", "SW-PS-11", ["Seasonal"]],
      ["Sugar cones", "Cones & Wafers", "Scoop Station", 2, "cases of 200", 3, 6, "Cone & Wafer Supply", "CW-SC-200", []],
      ["Waffle cones, large", "Cones & Wafers", "Scoop Station", 3, "cases of 120", 3, 6, "Cone & Wafer Supply", "CW-WC-120", ["Contains gluten"]],
      ["Cake cones", "Cones & Wafers", "Scoop Station", 5, "cases of 240", 3, 8, "Cone & Wafer Supply", "CW-CC-240", ["Contains gluten"]],
      ["Waffle bowls", "Cones & Wafers", "Scoop Station", 1, "cases of 60", 2, 5, "Cone & Wafer Supply", "CW-WB-60", ["Contains gluten"]],
      ["Hot fudge sauce", "Toppings & Sauces", "Scoop Station", 4, "3 L jugs", 3, 8, "Scoop Wholesale Co.", "SW-HF-3L", []],
      ["Caramel sauce", "Toppings & Sauces", "Scoop Station", 2, "3 L jugs", 3, 8, "Scoop Wholesale Co.", "SW-CS-3L", []],
      ["Rainbow sprinkles", "Toppings & Sauces", "Scoop Station", 3, "kg", 2, 6, "Scoop Wholesale Co.", "SW-RS-KG", ["Gluten-free"]],
      ["Crushed peanuts", "Toppings & Sauces", "Scoop Station", 1, "kg", 2, 5, "Scoop Wholesale Co.", "SW-CP-KG", ["Contains nuts"]],
      ["Chocolate chips", "Toppings & Sauces", "Dry Storage", 4, "kg", 3, 8, "Scoop Wholesale Co.", "SW-CH-KG", []],
      ["Maraschino cherries", "Toppings & Sauces", "Dry Storage", 2, "jars", 2, 6, "Scoop Wholesale Co.", "SW-MC-JR", []],
      ["Whipping cream", "Dairy & Ingredients", "Freezer Room", 3, "1 L cartons", 6, 12, "Dairyland Direct", "DD-WC-1L", []],
      ["Whole milk 4 L", "Dairy & Ingredients", "Freezer Room", 3, "jugs", 6, 12, "Dairyland Direct", "DD-WM-4L", []],
      ["Sweetened condensed milk", "Dairy & Ingredients", "Dry Storage", 6, "cans", 4, 12, "Dairyland Direct", "DD-CM-CN", []],
      ["Small cups, 4 oz", "Cups, Spoons & Packaging", "Front Counter", 340, "cups", 250, 800, "PackRight", "PR-SC-04", []],
      ["Large cups, 8 oz", "Cups, Spoons & Packaging", "Front Counter", 180, "cups", 250, 800, "PackRight", "PR-LC-08", []],
      ["Tasting spoons", "Cups, Spoons & Packaging", "Scoop Station", 900, "spoons", 500, 2000, "PackRight", "PR-TS-01", []],
      ["Sundae spoons", "Cups, Spoons & Packaging", "Front Counter", 420, "spoons", 300, 1000, "PackRight", "PR-SS-01", []],
      ["Pint take-home tubs + lids", "Cups, Spoons & Packaging", "Front Counter", 64, "tubs", 50, 200, "PackRight", "PR-PT-16", []],
      ["Paper napkins", "Cups, Spoons & Packaging", "Front Counter", 9, "packs", 6, 20, "PackRight", "PR-NP-05", []],
      ["Sanitizer spray", "Cleaning & Sanitation", "Scoop Station", 2, "bottles", 3, 8, "Costco Business Centre", "CBC-SS-750", []],
      ["Food-safe surface wipes", "Cleaning & Sanitation", "Scoop Station", 3, "canisters", 3, 8, "Costco Business Centre", "CBC-FW-01", []],
      ["Dish soap, commercial", "Cleaning & Sanitation", "Dry Storage", 2, "4 L jugs", 2, 6, "Costco Business Centre", "CBC-DS-4L", []],
      ["Disposable gloves, food prep", "Cleaning & Sanitation", "Scoop Station", 1, "boxes of 100", 3, 8, "Costco Business Centre", "CBC-GL-100", []],
      ["Paper towel rolls", "Cleaning & Sanitation", "Dry Storage", 13, "rolls", 10, 30, "Costco Business Centre", "CBC-PT-06", []]
    ]
  },
  "Café / Coffee Shop": {
    defaultName: "Riverside Café & Catering",
    zones: ["Kitchen", "Front Counter", "Storage", "Bar"],
    zoneOptions: ["Kitchen", "Front Counter", "Storage", "Bar", "Walk-in Fridge", "Freezer", "Office", "Stockroom"],
    freezers: ["Freezer"],
    colors: {
      "Coffee & Drinks": "#538d66",
      "Food & Ingredients": "#a18449",
      "Packaging & Service": "#5d7d9d",
      "Cleaning & Janitorial": "#b0614f",
      "Office & Admin": "#876da1",
      "Equipment & Smallwares": "#478a81"
    },
    items: [
      ["Espresso beans, house blend", "Coffee & Drinks", "Storage", 6, "1 kg bags", 8, 20, "Bridgehead Wholesale", "BH-EB-100", []],
      ["Oat milk", "Coffee & Drinks", "Kitchen", 14, "cartons", 12, 36, "Bridgehead Wholesale", "BH-OM-012", ["Gluten-free"]],
      ["Whole milk 4 L", "Coffee & Drinks", "Kitchen", 3, "jugs", 6, 12, "Dairyland Direct", "DD-WM-4L", []],
      ["Orange juice 1.89 L", "Coffee & Drinks", "Kitchen", 9, "bottles", 6, 18, "Dairyland Direct", "DD-OJ-189", []],
      ["Sparkling water", "Coffee & Drinks", "Bar", 22, "cans", 18, 48, "Bridgehead Wholesale", "BH-SW-355", []],
      ["Croissant dough, frozen", "Food & Ingredients", "Kitchen", 4, "cases of 24", 3, 8, "Boulangerie Supply Co.", "BS-CD-24", ["Contains gluten"]],
      ["Butter, unsalted", "Food & Ingredients", "Kitchen", 11, "blocks", 8, 24, "Dairyland Direct", "DD-BU-454", []],
      ["Eggs, free-run large", "Food & Ingredients", "Kitchen", 5, "flats of 30", 4, 10, "Dairyland Direct", "DD-EG-30", []],
      ["All-purpose flour", "Food & Ingredients", "Storage", 2, "10 kg bags", 3, 6, "Boulangerie Supply Co.", "BS-FL-10", ["Contains gluten"]],
      ["Granulated sugar", "Food & Ingredients", "Storage", 7, "2 kg bags", 4, 10, "Boulangerie Supply Co.", "BS-SU-02", []],
      ["Chicken breast, fresh", "Food & Ingredients", "Kitchen", 0, "kg", 5, 15, "Maple Meats", "MM-CB-KG", []],
      ["Mixed salad greens", "Food & Ingredients", "Kitchen", 3, "bags", 4, 10, "Valley Produce", "VP-SG-01", []],
      ["Takeout cups, 12 oz", "Packaging & Service", "Front Counter", 340, "cups", 250, 800, "PackRight", "PR-TC-12", []],
      ["Cup lids, 12 oz", "Packaging & Service", "Front Counter", 180, "lids", 250, 800, "PackRight", "PR-CL-12", []],
      ["Paper napkins", "Packaging & Service", "Front Counter", 9, "packs", 6, 20, "PackRight", "PR-NP-05", []],
      ["Bakery boxes, medium", "Packaging & Service", "Storage", 42, "boxes", 30, 100, "PackRight", "PR-BB-M", []],
      ["Dish soap, commercial", "Cleaning & Janitorial", "Kitchen", 2, "4 L jugs", 2, 6, "CleanSource", "CS-DS-4L", []],
      ["Sanitizer spray", "Cleaning & Janitorial", "Kitchen", 5, "bottles", 4, 12, "CleanSource", "CS-SS-750", []],
      ["Paper towel rolls", "Cleaning & Janitorial", "Storage", 13, "rolls", 10, 30, "CleanSource", "CS-PT-06", []],
      ["Garbage bags, large", "Cleaning & Janitorial", "Storage", 1, "boxes of 100", 2, 5, "CleanSource", "CS-GB-100", []],
      ["Receipt paper rolls", "Office & Admin", "Front Counter", 8, "rolls", 6, 20, "PackRight", "PR-RP-80", []],
      ["Printer paper A4", "Office & Admin", "Storage", 4, "reams", 3, 8, "Staples Business", "SB-PP-A4", []],
      ["Guest cheques pads", "Office & Admin", "Front Counter", 6, "pads", 4, 12, "Staples Business", "SB-GC-50", []],
      ["Bar towels", "Equipment & Smallwares", "Kitchen", 18, "towels", 12, 36, "CleanSource", "CS-BT-12", []],
      ["Portafilter baskets, 58 mm", "Equipment & Smallwares", "Bar", 3, "baskets", 2, 4, "Bridgehead Wholesale", "BH-PF-58", []],
      ["Light bulbs, LED E27", "Equipment & Smallwares", "Storage", 0, "bulbs", 4, 12, "Staples Business", "SB-LB-E27", []]
    ]
  },
  "Restaurant": {
    defaultName: "The Corner Table",
    zones: ["Kitchen", "Walk-in Fridge", "Dry Storage", "Front of House"],
    zoneOptions: ["Kitchen", "Walk-in Fridge", "Dry Storage", "Front of House", "Freezer", "Dish Pit", "Bar"],
    freezers: ["Walk-in Freezer"],
    colors: { "Proteins": "#538d66", "Produce": "#a18449", "Pantry & Dry Goods": "#5d7d9d", "Dairy & Eggs": "#b0614f", "Packaging & Takeout": "#876da1", "Cleaning": "#478a81" },
    items: [
      ["Chicken breast, fresh", "Proteins", "Walk-in Fridge", 4, "kg", 8, 20, "Restaurant Wholesale Co.", "RW-CB-KG", []],
      ["Ground beef 80/20", "Proteins", "Walk-in Fridge", 6, "kg", 8, 20, "Restaurant Wholesale Co.", "RW-GB-KG", []],
      ["Atlantic salmon fillets", "Proteins", "Walk-in Fridge", 0, "kg", 4, 10, "Harbour Seafood", "HS-SF-KG", []],
      ["Roma tomatoes", "Produce", "Walk-in Fridge", 5, "kg", 6, 15, "Valley Produce", "VP-RT-KG", []],
      ["Romaine lettuce", "Produce", "Walk-in Fridge", 3, "cases", 3, 8, "Valley Produce", "VP-RL-CS", []],
      ["Yellow onions", "Produce", "Dry Storage", 12, "kg", 8, 25, "Valley Produce", "VP-YO-KG", []],
      ["Jasmine rice", "Pantry & Dry Goods", "Dry Storage", 2, "10 kg bags", 3, 6, "Restaurant Wholesale Co.", "RW-JR-10", ["Gluten-free"]],
      ["Olive oil", "Pantry & Dry Goods", "Kitchen", 3, "3 L jugs", 3, 8, "Restaurant Wholesale Co.", "RW-OO-3L", []],
      ["Eggs, large", "Dairy & Eggs", "Walk-in Fridge", 4, "flats of 30", 4, 10, "Dairyland Direct", "DD-EG-30", []],
      ["Shredded mozzarella", "Dairy & Eggs", "Walk-in Fridge", 5, "kg", 6, 12, "Dairyland Direct", "DD-MZ-KG", []],
      ["Takeout containers, large", "Packaging & Takeout", "Front of House", 120, "containers", 150, 400, "PackRight", "PR-TC-LG", []],
      ["Sanitizer, food-contact", "Cleaning", "Kitchen", 1, "bottles", 3, 8, "CleanSource", "CS-SF-01", []]
    ]
  },
  "Independent Restaurant": {
    defaultName: "The Local Table",
    zones: ["Kitchen", "Walk-in Fridge", "Dry Store", "Front of House"],
    zoneOptions: ["Kitchen", "Walk-in Fridge", "Dry Store", "Front of House", "Freezer", "Dish Pit", "Bar", "Cellar"],
    freezers: ["Freezer"],
    colors: { "Proteins": "#538d66", "Produce": "#a18449", "Dairy & Eggs": "#b0614f", "Pantry & Dry Goods": "#5d7d9d", "Bar & Beverage": "#876da1", "Packaging & Takeout": "#478a81", "Cleaning": "#478a81" },
    items: [
      ["Chicken breast, fresh", "Proteins", "Walk-in Fridge", 5, "kg", 8, 20, "Restaurant Wholesale Co.", "RW-CB-KG", []],
      ["Ground beef", "Proteins", "Walk-in Fridge", 6, "kg", 8, 20, "Restaurant Wholesale Co.", "RW-GB-KG", []],
      ["Bacon", "Proteins", "Walk-in Fridge", 3, "kg", 4, 10, "Restaurant Wholesale Co.", "RW-BC-KG", []],
      ["Fish fillets, fresh", "Proteins", "Walk-in Fridge", 0, "kg", 4, 10, "Harbour Seafood", "HS-FF-KG", []],
      ["Pork shoulder", "Proteins", "Walk-in Fridge", 4, "kg", 5, 12, "Restaurant Wholesale Co.", "RW-PS-KG", []],
      ["Roma tomatoes", "Produce", "Walk-in Fridge", 5, "kg", 6, 15, "Valley Produce", "VP-RT-KG", []],
      ["Yellow onions", "Produce", "Dry Store", 12, "kg", 8, 25, "Valley Produce", "VP-YO-KG", []],
      ["Russet potatoes", "Produce", "Dry Store", 15, "kg", 10, 30, "Valley Produce", "VP-RP-KG", []],
      ["Romaine lettuce", "Produce", "Walk-in Fridge", 3, "cases", 3, 8, "Valley Produce", "VP-RL-CS", []],
      ["Fresh lemons", "Produce", "Walk-in Fridge", 2, "kg", 3, 8, "Valley Produce", "VP-LE-KG", []],
      ["Garlic", "Produce", "Dry Store", 1, "kg", 2, 5, "Valley Produce", "VP-GA-KG", []],
      ["Eggs, large", "Dairy & Eggs", "Walk-in Fridge", 4, "flats of 30", 4, 10, "Dairyland Direct", "DD-EG-30", []],
      ["Butter, unsalted", "Dairy & Eggs", "Walk-in Fridge", 8, "blocks", 8, 20, "Dairyland Direct", "DD-BU-454", []],
      ["Whole milk 4 L", "Dairy & Eggs", "Walk-in Fridge", 3, "jugs", 4, 10, "Dairyland Direct", "DD-WM-4L", []],
      ["Shredded mozzarella", "Dairy & Eggs", "Walk-in Fridge", 5, "kg", 6, 12, "Dairyland Direct", "DD-MZ-KG", []],
      ["Whipping cream", "Dairy & Eggs", "Walk-in Fridge", 4, "1 L cartons", 6, 12, "Dairyland Direct", "DD-WC-1L", []],
      ["All-purpose flour", "Pantry & Dry Goods", "Dry Store", 2, "10 kg bags", 3, 6, "Restaurant Wholesale Co.", "RW-FL-10", ["Contains gluten"]],
      ["Long-grain rice", "Pantry & Dry Goods", "Dry Store", 2, "10 kg bags", 3, 6, "Restaurant Wholesale Co.", "RW-RC-10", ["Gluten-free"]],
      ["Dry pasta", "Pantry & Dry Goods", "Dry Store", 6, "kg", 6, 14, "Restaurant Wholesale Co.", "RW-PA-KG", ["Contains gluten"]],
      ["Olive oil", "Pantry & Dry Goods", "Kitchen", 3, "3 L jugs", 3, 8, "Restaurant Wholesale Co.", "RW-OO-3L", []],
      ["Canned tomatoes", "Pantry & Dry Goods", "Dry Store", 10, "cans", 12, 30, "Restaurant Wholesale Co.", "RW-CT-CN", []],
      ["Granulated sugar", "Pantry & Dry Goods", "Dry Store", 5, "2 kg bags", 4, 10, "Restaurant Wholesale Co.", "RW-SU-02", []],
      ["Coffee beans", "Pantry & Dry Goods", "Dry Store", 3, "1 kg bags", 4, 10, "Bridgehead Wholesale", "BH-CB-100", []],
      ["Cola, cans", "Bar & Beverage", "Front of House", 24, "cans", 24, 72, "Beverage Wholesale", "BW-CO-355", []],
      ["Sparkling water", "Bar & Beverage", "Front of House", 18, "cans", 18, 48, "Beverage Wholesale", "BW-SW-355", []],
      ["Orange juice 1.89 L", "Bar & Beverage", "Walk-in Fridge", 4, "bottles", 4, 10, "Dairyland Direct", "DD-OJ-189", []],
      ["House red wine 750 mL", "Bar & Beverage", "Front of House", 6, "bottles", 8, 20, "Wine Merchant", "WM-HR-750", []],
      ["Takeout containers, large", "Packaging & Takeout", "Front of House", 120, "containers", 150, 400, "PackRight", "PR-TC-LG", []],
      ["Takeout containers, small", "Packaging & Takeout", "Front of House", 90, "containers", 120, 300, "PackRight", "PR-TC-SM", []],
      ["Paper bags", "Packaging & Takeout", "Front of House", 140, "bags", 150, 400, "PackRight", "PR-PB-01", []],
      ["Paper napkins", "Packaging & Takeout", "Front of House", 8, "packs", 6, 20, "PackRight", "PR-NP-05", []],
      ["Dish soap, commercial", "Cleaning", "Kitchen", 2, "4 L jugs", 2, 6, "CleanSource", "CS-DS-4L", []],
      ["Sanitizer, food-contact", "Cleaning", "Kitchen", 1, "bottles", 3, 8, "CleanSource", "CS-SF-01", []],
      ["Degreaser spray", "Cleaning", "Kitchen", 1, "bottles", 2, 5, "CleanSource", "CS-DG-750", []],
      ["Disposable gloves, food prep", "Cleaning", "Kitchen", 2, "boxes of 100", 3, 8, "CleanSource", "CS-GL-100", []],
      ["Paper towel rolls", "Cleaning", "Dry Store", 10, "rolls", 10, 30, "CleanSource", "CS-PT-06", []],
      ["Garbage bags, large", "Cleaning", "Dry Store", 1, "boxes of 100", 2, 5, "CleanSource", "CS-GB-100", []]
    ]
  },
  "Bar / Pub": {
    defaultName: "The Local Tap",
    zones: ["Bar", "Cellar", "Storage", "Kitchen"],
    zoneOptions: ["Bar", "Cellar", "Storage", "Kitchen", "Patio", "Office"],
    freezers: [],
    colors: { "Spirits": "#538d66", "Beer & Wine": "#a18449", "Mixers & Garnish": "#5d7d9d", "Glassware & Service": "#b0614f", "Cleaning": "#876da1" },
    items: [
      ["House vodka 1.14 L", "Spirits", "Bar", 3, "bottles", 4, 10, "Liquor Wholesale", "LW-VO-114", []],
      ["London dry gin 1.14 L", "Spirits", "Bar", 2, "bottles", 3, 8, "Liquor Wholesale", "LW-GN-114", []],
      ["Bourbon 750 mL", "Spirits", "Bar", 5, "bottles", 4, 10, "Liquor Wholesale", "LW-BO-750", []],
      ["Draught lager — keg", "Beer & Wine", "Cellar", 1, "kegs", 2, 5, "Brewery Direct", "BD-LG-KG", ["Contains gluten"]],
      ["IPA — cans", "Beer & Wine", "Cellar", 36, "cans", 48, 120, "Brewery Direct", "BD-IPA-355", ["Contains gluten"]],
      ["House red wine 750 mL", "Beer & Wine", "Cellar", 8, "bottles", 10, 24, "Wine Merchant", "WM-HR-750", []],
      ["Tonic water", "Mixers & Garnish", "Bar", 18, "cans", 24, 72, "Beverage Wholesale", "BW-TW-355", []],
      ["Fresh limes", "Mixers & Garnish", "Bar", 2, "kg", 3, 8, "Valley Produce", "VP-LM-KG", []],
      ["Simple syrup", "Mixers & Garnish", "Bar", 2, "1 L bottles", 3, 8, "Beverage Wholesale", "BW-SS-1L", []],
      ["Pint glasses", "Glassware & Service", "Bar", 28, "glasses", 36, 72, "Bar Supply Co.", "BS-PG-16", []],
      ["Cocktail napkins", "Glassware & Service", "Bar", 4, "packs", 6, 16, "PackRight", "PR-CN-01", []],
      ["Glass cleaner spray", "Cleaning", "Bar", 1, "bottles", 2, 6, "CleanSource", "CS-GC-750", []]
    ]
  },
  "Bakery": {
    defaultName: "Golden Crust Bakery",
    zones: ["Bakery Kitchen", "Front Counter", "Dry Storage", "Fridge"],
    zoneOptions: ["Bakery Kitchen", "Front Counter", "Dry Storage", "Fridge", "Freezer", "Display Case"],
    freezers: ["Freezer"],
    colors: { "Flour & Baking": "#538d66", "Dairy & Eggs": "#a18449", "Fillings & Toppings": "#5d7d9d", "Packaging": "#b0614f", "Cleaning": "#876da1" },
    items: [
      ["Bread flour", "Flour & Baking", "Dry Storage", 2, "10 kg bags", 3, 7, "Boulangerie Supply Co.", "BS-BF-10", ["Contains gluten"]],
      ["All-purpose flour", "Flour & Baking", "Dry Storage", 3, "10 kg bags", 3, 7, "Boulangerie Supply Co.", "BS-FL-10", ["Contains gluten"]],
      ["Granulated sugar", "Flour & Baking", "Dry Storage", 6, "2 kg bags", 4, 10, "Boulangerie Supply Co.", "BS-SU-02", []],
      ["Active dry yeast", "Flour & Baking", "Dry Storage", 1, "500 g packs", 2, 5, "Boulangerie Supply Co.", "BS-YE-500", []],
      ["Butter, unsalted", "Dairy & Eggs", "Fridge", 9, "blocks", 10, 24, "Dairyland Direct", "DD-BU-454", []],
      ["Eggs, large", "Dairy & Eggs", "Fridge", 5, "flats of 30", 4, 10, "Dairyland Direct", "DD-EG-30", []],
      ["Dark chocolate, baking", "Fillings & Toppings", "Dry Storage", 4, "kg", 3, 9, "Boulangerie Supply Co.", "BS-DC-KG", []],
      ["Wild blueberry filling", "Fillings & Toppings", "Fridge", 2, "tubs", 3, 8, "Boulangerie Supply Co.", "BS-BF-TB", ["Seasonal"]],
      ["Bakery boxes, medium", "Packaging", "Front Counter", 38, "boxes", 40, 120, "PackRight", "PR-BB-M", []],
      ["Parchment sheets", "Packaging", "Bakery Kitchen", 2, "packs", 3, 8, "PackRight", "PR-PS-01", []],
      ["Bread bags", "Packaging", "Front Counter", 140, "bags", 150, 400, "PackRight", "PR-BB-01", []],
      ["Oven cleaner", "Cleaning", "Bakery Kitchen", 1, "bottles", 2, 5, "CleanSource", "CS-OC-01", []]
    ]
  },
  "Retail Store": {
    defaultName: "Main Street Goods",
    zones: ["Sales Floor", "Stockroom", "Front Till", "Window Display"],
    zoneOptions: ["Sales Floor", "Stockroom", "Front Till", "Window Display", "Back Office", "Fitting Rooms"],
    freezers: [],
    colors: { "Best Sellers": "#538d66", "Apparel": "#a18449", "Home Goods": "#5d7d9d", "Seasonal": "#b0614f", "Bags & Packaging": "#876da1", "Cleaning": "#478a81" },
    items: [
      ["Logo tee, medium", "Apparel", "Sales Floor", 14, "units", 12, 36, "Apparel Wholesale", "AW-LT-M", []],
      ["Logo hoodie, large", "Apparel", "Sales Floor", 4, "units", 8, 24, "Apparel Wholesale", "AW-LH-L", []],
      ["Scented candle, cedar", "Home Goods", "Sales Floor", 9, "units", 12, 30, "Home Wholesale", "HW-CC-01", []],
      ["Ceramic mug, house design", "Home Goods", "Sales Floor", 22, "units", 18, 48, "Home Wholesale", "HW-CM-01", []],
      ["Gift set, holiday", "Seasonal", "Window Display", 3, "sets", 8, 24, "Seasonal Wholesale", "SW-GS-HO", ["Seasonal"]],
      ["Reusable shopping bags", "Bags & Packaging", "Front Till", 60, "bags", 80, 250, "PackRight", "PR-RB-01", []],
      ["Small paper bags", "Bags & Packaging", "Front Till", 180, "bags", 200, 600, "PackRight", "PR-SB-01", []],
      ["Price tags, blank", "Bags & Packaging", "Stockroom", 2, "rolls", 3, 8, "Retail Supply Co.", "RS-PT-01", []],
      ["Receipt paper rolls", "Bags & Packaging", "Front Till", 5, "rolls", 6, 20, "PackRight", "PR-RP-80", []],
      ["All-purpose cleaner", "Cleaning", "Stockroom", 2, "bottles", 2, 6, "CleanSource", "CS-AP-01", []],
      ["Glass cleaner", "Cleaning", "Stockroom", 1, "bottles", 2, 5, "CleanSource", "CS-GC-750", []],
      ["AA batteries, display pack", "Best Sellers", "Front Till", 7, "packs", 10, 30, "Retail Supply Co.", "RS-AA-08", []]
    ]
  },
  "Food Truck": {
    defaultName: "Rolling Kitchen",
    zones: ["Truck Kitchen", "Commissary Storage", "Fridge", "Service Window"],
    zoneOptions: ["Truck Kitchen", "Commissary Storage", "Fridge", "Service Window", "Freezer", "Propane Cage"],
    freezers: ["Truck Freezer"],
    colors: { "Proteins": "#538d66", "Produce": "#a18449", "Buns & Wraps": "#5d7d9d", "Sauces & Condiments": "#b0614f", "Packaging": "#876da1", "Cleaning & Fuel": "#478a81" },
    items: [
      ["Burger patties, frozen", "Proteins", "Fridge", 18, "patties", 30, 80, "Restaurant Wholesale Co.", "RW-BP-FR", []],
      ["Chicken thighs", "Proteins", "Fridge", 3, "kg", 6, 15, "Restaurant Wholesale Co.", "RW-CT-KG", []],
      ["Shredded lettuce", "Produce", "Fridge", 2, "bags", 3, 8, "Valley Produce", "VP-SL-BG", []],
      ["Sliced tomatoes", "Produce", "Fridge", 2, "kg", 3, 7, "Valley Produce", "VP-ST-KG", []],
      ["Brioche buns", "Buns & Wraps", "Commissary Storage", 24, "buns", 36, 96, "Boulangerie Supply Co.", "BS-BB-06", ["Contains gluten"]],
      ["Flour tortillas, large", "Buns & Wraps", "Commissary Storage", 30, "wraps", 36, 90, "Boulangerie Supply Co.", "BS-FT-LG", ["Contains gluten"]],
      ["House burger sauce", "Sauces & Condiments", "Truck Kitchen", 1, "2 L jugs", 2, 5, "Restaurant Wholesale Co.", "RW-BS-2L", []],
      ["Ketchup squeeze bottles", "Sauces & Condiments", "Service Window", 4, "bottles", 4, 10, "Restaurant Wholesale Co.", "RW-KC-SQ", []],
      ["Foil wrap sheets", "Packaging", "Service Window", 220, "sheets", 250, 700, "PackRight", "PR-FW-01", []],
      ["Paper boats, large", "Packaging", "Service Window", 90, "boats", 120, 350, "PackRight", "PR-PB-LG", []],
      ["Propane tank, full", "Cleaning & Fuel", "Commissary Storage", 1, "tanks", 2, 4, "Fuel Supplier", "FS-PT-20", []],
      ["Degreaser spray", "Cleaning & Fuel", "Truck Kitchen", 1, "bottles", 2, 5, "CleanSource", "CS-DG-750", []]
    ]
  },
  "Other": {
    defaultName: "My Business",
    zones: ["Main Area", "Storage", "Front Counter", "Back Room"],
    zoneOptions: ["Main Area", "Storage", "Front Counter", "Back Room", "Kitchen", "Fridge", "Freezer", "Office"],
    freezers: ["Freezer"],
    colors: { "Food & Ingredients": "#538d66", "Drinks": "#a18449", "Packaging": "#5d7d9d", "Cleaning & Supplies": "#b0614f", "Office": "#876da1" },
    items: [
      ["House staple item A", "Food & Ingredients", "Storage", 4, "units", 5, 12, "General Wholesale", "GW-A-01", []],
      ["House staple item B", "Food & Ingredients", "Storage", 7, "units", 5, 15, "General Wholesale", "GW-B-01", []],
      ["Fresh milk / main drink base", "Drinks", "Main Area", 3, "units", 6, 12, "General Wholesale", "GW-D-01", []],
      ["Bottled water / canned drinks", "Drinks", "Front Counter", 18, "units", 24, 60, "General Wholesale", "GW-D-02", []],
      ["Takeaway packaging, standard", "Packaging", "Front Counter", 140, "units", 150, 400, "PackRight", "PR-GN-01", []],
      ["Napkins / paper goods", "Packaging", "Front Counter", 5, "packs", 6, 18, "PackRight", "PR-NP-05", []],
      ["All-purpose cleaner", "Cleaning & Supplies", "Storage", 2, "bottles", 2, 6, "CleanSource", "CS-AP-01", []],
      ["Hand soap / sanitizer", "Cleaning & Supplies", "Main Area", 2, "bottles", 3, 8, "CleanSource", "CS-HS-01", []],
      ["Paper towels", "Cleaning & Supplies", "Storage", 9, "rolls", 10, 24, "CleanSource", "CS-PT-06", []],
      ["Receipt / printer paper", "Office", "Front Counter", 4, "rolls", 5, 15, "PackRight", "PR-RP-80", []],
      ["Pens & admin basics", "Office", "Back Room", 6, "packs", 4, 12, "Staples Business", "SB-PN-01", []],
      ["Light bulbs / batteries", "Office", "Storage", 0, "units", 4, 12, "Staples Business", "SB-LB-01", []]
    ]
  }
};

export const PACKS_TYPED = PACKS as unknown as Record<string, BitPack>;
export const BIZ_TYPES: string[] = Object.keys(PACKS);

/**
 * The category options a pack offers in the setup questionnaire:
 * ONE combined list — the pack's categories and its former zones
 * together, all presented as categories, duplicate names merged.
 */
export function packCategoryOptions(pack: BitPack): string[] {
  return [...new Set([...Object.keys(pack.colors), ...pack.zoneOptions])];
}

// Food & beverage oriented business types — every type except
// Retail Store and Other. Only these businesses get freezer checks
// (in the setup review, the Inventory Checks tab, the finish
// summary, and the order email).
export const FOOD_AND_BEVERAGE_TYPES: string[] = [
  "Ice Cream Shop",
  "Café / Coffee Shop",
  "Restaurant",
  "Independent Restaurant",
  "Bar / Pub",
  "Bakery",
  "Food Truck",
];

export function isFoodAndBeverageType(type: string): boolean {
  return FOOD_AND_BEVERAGE_TYPES.includes(type);
}

// ---- Business-type needs profiles (Alpha 0.75) -------------------
// Each business type carries a needs profile, researched per type
// (Nov 14, 2026), that switches on the inventory features that
// type uniquely needs. The profile is keyed off the business's
// stored type — a business created from a questionnaire type (in
// setup, or added later through the same questionnaire) carries
// its type's profile; the server applies the same profiles to
// gate the matching actions, and getBitState returns them on the
// business as `needs`. Freezer temperature checks predate the
// profiles and keep their existing rule (food & beverage types
// with a freezer list); the Ice Cream Shop profile is the one
// whose note calls them out, alongside its new expiry tracking.
export interface BitNeedsProfile {
  /** Items can carry an expiry date; near/past dates are flagged. */
  expiryTracking: boolean;
  /** A waste log in the Inventory tab that deducts stock. */
  wasteLog: boolean;
  /** Inventory Checks accept counts in tenths (open bottles/kegs). */
  fractionalCounting: boolean;
  /** A production & batch log in the Inventory tab (Derek,
      2026-12-08): each batch made is recorded — date, batch size,
      ingredients, yield — and the yield adds to stock. For
      businesses that make what they sell. */
  productionLog: boolean;
  /** The setup review's "Considered for this business type" note. */
  note: string;
}

const NO_NEEDS: BitNeedsProfile = {
  expiryTracking: false,
  wasteLog: false,
  fractionalCounting: false,
  productionLog: false,
  note: "No type-specific needs — standard inventory.",
};

export const BIT_NEEDS_PROFILES: Record<string, BitNeedsProfile> = {
  "Ice Cream Shop": {
    expiryTracking: true,
    wasteLog: true,
    fractionalCounting: false,
    productionLog: true,
    note: "Freezers must hold −18°C or colder, so freezer temperature checks are on. Dairy and toppings are perishable, so expiry tracking is on. Everything is made in house, so a production & batch log is on — each batch is recorded in the Inventory tab and its yield lands on stock. A waste log is on for melted, spoiled or dropped tubs and batches — waste cost is real money in an ice cream shop, so it is tracked, not guessed.",
  },
  Restaurant: {
    expiryTracking: true,
    wasteLog: true,
    fractionalCounting: false,
    productionLog: false,
    note: "Perishable inventory is tracked by expiry date — use oldest-expiring stock first. A waste log is on for spoilage and expired stock.",
  },
  "Independent Restaurant": {
    expiryTracking: true,
    wasteLog: true,
    fractionalCounting: true,
    productionLog: false,
    note: "Perishable stock is tracked by expiry date — use oldest-expiring stock first. A waste log is on for spoilage and expired stock, the margin leak a small kitchen feels first. Open bottles and kegs are counted by fill level (tenths) during inventory checks.",
  },
  Bakery: {
    expiryTracking: true,
    wasteLog: false,
    fractionalCounting: false,
    productionLog: true,
    note: "Baked goods and ingredients keep only a few days, so expiry tracking is on — dates are flagged as they near. The day's bake is made in house, so a production & batch log is on — each batch is recorded in the Inventory tab and its yield lands on stock.",
  },
  "Café / Coffee Shop": {
    expiryTracking: true,
    wasteLog: false,
    fractionalCounting: false,
    productionLog: false,
    note: "Milk, cream and pastries are short-dated, so expiry tracking is on for the perishables.",
  },
  "Bar / Pub": {
    expiryTracking: false,
    wasteLog: false,
    fractionalCounting: true,
    productionLog: false,
    note: "Open bottles and kegs are counted by fill level (tenths) during inventory checks.",
  },
  "Food Truck": {
    expiryTracking: true,
    wasteLog: false,
    fractionalCounting: false,
    productionLog: false,
    note: "Storage is tight and stock is perishable, so expiry tracking is on — check dates as you load each day.",
  },
  "Retail Store": { ...NO_NEEDS },
  Other: { ...NO_NEEDS },
};

/** The needs profile for a business type (unknown types get the
    empty profile, exactly like "Other"). */
export function bitNeedsProfile(type: string): BitNeedsProfile {
  return BIT_NEEDS_PROFILES[type] ?? NO_NEEDS;
}

// ---- Curated profile: Ed's Real Scoop (Derek, 2026-12-07) --------
// A researched customization of the Ice Cream Shop template for
// one real shop — Ed's Real Scoop, Etobicoke (Mimico), 2370 Lake
// Shore Blvd W — put together from the shop's own site and local
// listings (sources below, also shown in the app) so Derek can
// show the owner a BIT setup modelled on their actual business:
// every location makes its own small-batch menu in house from
// 150+ recipes across four families (ice cream, gelato, sorbet,
// frozen yogurt); the standard flavours below are the ones the
// shop says are on at all locations all the time; waffle cones
// are made in house; take-home pints and ice cream cakes are core
// lines alongside scoops, sundaes, shakes and affogatos. Counts
// and pars are starting points in the generic pack's style — the
// shop's real numbers are for the owner to set after a first
// count. Surfaced in Settings → Business → Business profiles,
// where applying it creates the business through the same
// completeBitSetup path the setup wizard uses.
export interface BitCuratedProfile {
  businessName: string;
  businessType: string;
  location: string;
  about: string;
  highlights: string[];
  /** Working areas, shown on the profile card (display only —
      categories remain the organizing concept, as everywhere). */
  areas: string[];
  /** Opening hours, when the profile carries them: one open
      time for every day plus a close time per weekday key
      (mon…sun, "HH:MM" 24-hour). The Staff & Scheduling
      calendar highlights these hours on this business's days
      and flags shifts that fall outside them. */
  operatingHours?: {
    open: string;
    closeByDay: Record<string, string>;
    summary: string;
  };
  categories: string[];
  freezers: string[];
  colors: Record<string, string>;
  items: BitPack["items"];
  sources: { label: string; url: string }[];
}

export const EDS_REAL_SCOOP_PROFILE: BitCuratedProfile = {
  businessName: "Ed's Real Scoop",
  businessType: "Ice Cream Shop",
  location: "2370 Lake Shore Blvd W, Etobicoke (Mimico)",
  about:
    "Independent Toronto ice cream parlour — the Etobicoke shop sits in Mimico on Lake Shore Blvd W, one of four locations (two more in The Beaches, one on Roncesvalles). Each location makes its own small-batch menu in house from 150+ recipes, rotating specialty flavours around a standard list that is always on. Waffle cones are made in house, and take-home pints and ice cream cakes are core lines alongside scoops, sundaes, shakes and affogatos.",
  highlights: [
    "Signature scoop: Burnt Marshmallow — first on the standard list.",
    "Standard flavours, on at every location all the time: Burnt Marshmallow, Tahitian Vanilla Bean, Chocolate, Strawberry, Cookies and Cream, French Mint, Tanzanian Dark Chocolate Gelato, Pistachio Gelato, Mango Sorbet and Lemon Sorbet.",
    "Four families, all made in house: ice cream (rich cream base), gelato (milk-based), sorbet (dairy-free, water-based) and hard-scoop frozen yogurt.",
    "Open daily from noon — until 9:30 p.m. Sunday to Thursday, 10 p.m. Friday and Saturday.",
    "Walk-in counter at the Etobicoke shop — benches outside, no indoor seating.",
  ],
  operatingHours: {
    open: "12:00",
    closeByDay: {
      sun: "21:30",
      mon: "21:30",
      tue: "21:30",
      wed: "21:30",
      thu: "21:30",
      fri: "22:00",
      sat: "22:00",
    },
    summary:
      "Open daily from noon — until 9:30 p.m. Sunday to Thursday, 10 p.m. Friday and Saturday.",
  },
  areas: ["Dipping Cabinet", "Back Freezer", "Prep & Making Room", "Front Counter", "Dry Storage"],
  categories: [
    "Ice Cream — Made In-House",
    "Gelato & Sorbet — Made In-House",
    "Ingredients & Bases",
    "Cones — Made In-House & Bought",
    "Pints, Cakes & Take-Home",
    "Drinks & Counter",
    "Cups, Spoons & Cleaning",
  ],
  freezers: ["Dipping Cabinet", "Back Freezer"],
  colors: {
    "Ice Cream — Made In-House": "#538d66",
    "Gelato & Sorbet — Made In-House": "#876da1",
    "Ingredients & Bases": "#b0614f",
    "Cones — Made In-House & Bought": "#a18449",
    "Pints, Cakes & Take-Home": "#5d7d9d",
    "Drinks & Counter": "#478a81",
    "Cups, Spoons & Cleaning": "#538d66",
  },
  items: [
    ["Burnt Marshmallow — 11 L tub", "Ice Cream — Made In-House", "Dipping Cabinet", 3, "11 L tubs", 2, 6, "Made in-house", "", ["Signature"]],
    ["Tahitian Vanilla Bean — 11 L tub", "Ice Cream — Made In-House", "Dipping Cabinet", 3, "11 L tubs", 2, 6, "Made in-house", "", []],
    ["Chocolate — 11 L tub", "Ice Cream — Made In-House", "Dipping Cabinet", 3, "11 L tubs", 2, 6, "Made in-house", "", []],
    ["Strawberry — 11 L tub", "Ice Cream — Made In-House", "Dipping Cabinet", 2, "11 L tubs", 2, 6, "Made in-house", "", []],
    ["Cookies and Cream — 11 L tub", "Ice Cream — Made In-House", "Dipping Cabinet", 3, "11 L tubs", 2, 6, "Made in-house", "", ["Contains gluten"]],
    ["French Mint — 11 L tub", "Ice Cream — Made In-House", "Dipping Cabinet", 2, "11 L tubs", 2, 6, "Made in-house", "", []],
    ["Coffee Toffee — 11 L tub", "Ice Cream — Made In-House", "Dipping Cabinet", 2, "11 L tubs", 1, 4, "Made in-house", "", []],
    ["S'mores — 11 L tub", "Ice Cream — Made In-House", "Dipping Cabinet", 1, "11 L tubs", 1, 4, "Made in-house", "", []],
    ["Rum Raisin — 11 L tub", "Ice Cream — Made In-House", "Dipping Cabinet", 1, "11 L tubs", 1, 4, "Made in-house", "", []],
    ["Sweet Cream — 11 L tub", "Ice Cream — Made In-House", "Dipping Cabinet", 2, "11 L tubs", 1, 4, "Made in-house", "", []],
    ["Tanzanian Dark Chocolate Gelato — 11 L tub", "Gelato & Sorbet — Made In-House", "Dipping Cabinet", 2, "11 L tubs", 2, 5, "Made in-house", "", []],
    ["Pistachio Gelato — 11 L tub", "Gelato & Sorbet — Made In-House", "Dipping Cabinet", 2, "11 L tubs", 2, 5, "Made in-house", "", ["Contains nuts"]],
    ["Bacio Gelato — 11 L tub", "Gelato & Sorbet — Made In-House", "Dipping Cabinet", 1, "11 L tubs", 1, 4, "Made in-house", "", ["Contains nuts"]],
    ["Mango Sorbet — 11 L tub", "Gelato & Sorbet — Made In-House", "Dipping Cabinet", 2, "11 L tubs", 2, 5, "Made in-house", "", ["Dairy-free"]],
    ["Lemon Sorbet — 11 L tub", "Gelato & Sorbet — Made In-House", "Dipping Cabinet", 2, "11 L tubs", 2, 5, "Made in-house", "", ["Dairy-free"]],
    ["Raspberry Sorbet — 11 L tub", "Gelato & Sorbet — Made In-House", "Dipping Cabinet", 1, "11 L tubs", 1, 4, "Made in-house", "", ["Dairy-free"]],
    ["Ontario whole milk 4 L", "Ingredients & Bases", "Prep & Making Room", 4, "jugs", 8, 16, "Dairyland Direct", "DD-WM-4L", []],
    ["Ontario whipping cream, 35%", "Ingredients & Bases", "Prep & Making Room", 8, "1 L cartons", 12, 24, "Dairyland Direct", "DD-WC-1L", []],
    ["Tahitian vanilla beans", "Ingredients & Bases", "Prep & Making Room", 1, "packs", 2, 4, "Scoop Wholesale Co.", "SW-TV-PK", []],
    ["Dutch cocoa powder", "Ingredients & Bases", "Dry Storage", 3, "kg", 3, 8, "Scoop Wholesale Co.", "SW-DC-KG", []],
    ["Tanzanian dark chocolate, 73%", "Ingredients & Bases", "Dry Storage", 2, "kg", 2, 6, "Scoop Wholesale Co.", "SW-TD-KG", []],
    ["Sicilian pistachio paste", "Ingredients & Bases", "Dry Storage", 1, "kg", 2, 4, "Scoop Wholesale Co.", "SW-PP-KG", ["Contains nuts"]],
    ["Fresh strawberries", "Ingredients & Bases", "Prep & Making Room", 3, "kg", 4, 10, "Valley Produce", "VP-SB-KG", []],
    ["Marshmallows", "Ingredients & Bases", "Dry Storage", 2, "kg", 2, 6, "Scoop Wholesale Co.", "SW-MM-KG", []],
    ["Oreo cookie pieces", "Ingredients & Bases", "Dry Storage", 3, "kg", 3, 8, "Scoop Wholesale Co.", "SW-OC-KG", ["Contains gluten"]],
    ["Granulated sugar", "Ingredients & Bases", "Dry Storage", 4, "2 kg bags", 4, 10, "Dairyland Direct", "DD-SU-02", []],
    ["Waffle cones, house-made", "Cones — Made In-House & Bought", "Front Counter", 40, "cones", 60, 160, "Made in-house", "", []],
    ["Waffle cone batter, house batch", "Cones — Made In-House & Bought", "Prep & Making Room", 1, "batches", 2, 4, "Made in-house", "", []],
    ["Sugar cones", "Cones — Made In-House & Bought", "Front Counter", 2, "cases of 200", 2, 5, "Cone & Wafer Supply", "CW-SC-200", []],
    ["Cake cones", "Cones — Made In-House & Bought", "Front Counter", 3, "cases of 240", 2, 5, "Cone & Wafer Supply", "CW-CC-240", ["Contains gluten"]],
    ["Pint containers, 500 mL + lids", "Pints, Cakes & Take-Home", "Front Counter", 80, "containers", 100, 300, "PackRight", "PR-PT-500", []],
    ["Ice cream cake boxes", "Pints, Cakes & Take-Home", "Front Counter", 12, "boxes", 15, 40, "PackRight", "PR-CB-01", []],
    ["Cake boards", "Pints, Cakes & Take-Home", "Front Counter", 18, "boards", 20, 50, "PackRight", "PR-CBD-01", []],
    ["Espresso beans (affogato & shakes)", "Drinks & Counter", "Front Counter", 2, "1 kg bags", 2, 5, "Bridgehead Wholesale", "BH-EB-100", []],
    ["Hot chocolate mix", "Drinks & Counter", "Front Counter", 2, "kg", 2, 5, "Scoop Wholesale Co.", "SW-HC-KG", []],
    ["Coca-Cola cans, 355 mL", "Drinks & Counter", "Front Counter", 18, "cans", 24, 48, "Beverage Wholesale", "BW-CO-355", []],
    ["Canada Dry ginger ale cans, 355 mL", "Drinks & Counter", "Front Counter", 12, "cans", 24, 48, "Beverage Wholesale", "BW-GA-355", []],
    ["Diet Coca-Cola cans, 355 mL", "Drinks & Counter", "Front Counter", 8, "cans", 12, 36, "Beverage Wholesale", "BW-DC-355", []],
    ["Small cups, 4 oz", "Cups, Spoons & Cleaning", "Front Counter", 300, "cups", 250, 800, "PackRight", "PR-SC-04", []],
    ["Large cups, 8 oz", "Cups, Spoons & Cleaning", "Front Counter", 160, "cups", 250, 800, "PackRight", "PR-LC-08", []],
    ["Tasting spoons", "Cups, Spoons & Cleaning", "Front Counter", 800, "spoons", 500, 2000, "PackRight", "PR-TS-01", []],
    ["Sundae spoons", "Cups, Spoons & Cleaning", "Front Counter", 350, "spoons", 300, 1000, "PackRight", "PR-SS-01", []],
    ["Paper napkins", "Cups, Spoons & Cleaning", "Front Counter", 8, "packs", 6, 20, "PackRight", "PR-NP-05", []],
    ["Sanitizer spray", "Cups, Spoons & Cleaning", "Front Counter", 2, "bottles", 3, 8, "Costco Business Centre", "CBC-SS-750", []],
    ["Disposable gloves, food prep", "Cups, Spoons & Cleaning", "Front Counter", 1, "boxes of 100", 3, 8, "Costco Business Centre", "CBC-GL-100", []],
    ["Paper towel rolls", "Cups, Spoons & Cleaning", "Dry Storage", 10, "rolls", 10, 30, "Costco Business Centre", "CBC-PT-06", []]
  ],
  sources: [
    { label: "Ed's Real Scoop — Our Flavours (official site)", url: "https://www.edsrealscoop.com/ourflavours" },
    { label: "Very Toronto — Ed's Real Scoop, 2370 Lake Shore Blvd W", url: "https://www.verytoronto.com/places/ed-s-real-scoop-2370-lake-shore-blvd-w" },
    { label: "Wanderlog — Ed's Real Scoop, Toronto", url: "https://wanderlog.com/place/details/2370509/eds-real-scoop" },
  ],
};

// ---- Sample: Barrel House Korchma (Derek, 2026-12-07) ------------
// A sample Independent Restaurant business modelled on a real
// family-owned Ukrainian restaurant at 2385 Lake Shore Blvd W —
// right beside Ed's Real Scoop — drafted in
// ~/workspace/hitbit/Business-Templates.md ("Sample businesses:
// two Mimico restaurants") and checked against its public
// listings (sources below). The starter items are EXAMPLES drawn
// from its public menu (borscht with smoked pork, varenyky, salo,
// chicken Kyiv, nalysnyky, pelmeni, house-smoked meats, homemade
// liqueurs) — sample data only: no real stock counts, and the
// pars are starting points in the generic pack's style.
export const BARREL_HOUSE_PROFILE: BitCuratedProfile = {
  businessName: "Barrel House Korchma",
  businessType: "Independent Restaurant",
  location: "2385 Lake Shore Blvd W, Etobicoke",
  about:
    "Family-owned Ukrainian restaurant on Lake Shore Blvd W in Mimico — right beside Ed's Real Scoop. Founded by Mykhaylo and Nadiya Barylko in honour of their Ukrainian heritage, it is known for house-smoked meats and homemade liqueurs, with live music on weekend nights and takeout alongside the dining room. Open Tuesday to Sunday (closed Mondays): Tue–Thu noon–10 p.m., Fri noon–midnight, Sat 11 a.m.–midnight, Sun 11 a.m.–10 p.m.",
  highlights: [
    "Menu anchors: borscht with smoked pork, varenyky (homemade pierogies), pelmeni, salo, chicken Kyiv, nalysnyky, potato pancakes and shashlik.",
    "Smoking is a batch production process — like Ed's ice-cream making, it runs on a prep rhythm, not just shelf counts.",
    "Hybrid counting: pars for dry goods, dairy and packaging; weight for house-smoked meats and in-use produce; tenths for homemade liqueur bottles.",
    "Sample business: the starter items are examples drawn from the public menu — no real stock counts; theirs to set after a first count.",
  ],
  areas: ["Kitchen", "Smoke/prep area", "Bar", "Dry store", "Walk-in fridge", "Freezer", "Front of house"],
  categories: ["Proteins", "Produce", "Dairy & Eggs", "Pantry & Dry Goods", "Bar & Beverage", "Packaging & Takeout", "Cleaning"],
  freezers: ["Freezer"],
  colors: {
    "Proteins": "#538d66",
    "Produce": "#a18449",
    "Dairy & Eggs": "#b0614f",
    "Pantry & Dry Goods": "#5d7d9d",
    "Bar & Beverage": "#876da1",
    "Packaging & Takeout": "#478a81",
    "Cleaning": "#538d66",
  },
  items: [
    ["Smoked pork (for borscht)", "Proteins", "Smoke/prep area", 3, "kg", 4, 10, "Made in-house", "", []],
    ["House-smoked sausage (kovbasa)", "Proteins", "Smoke/prep area", 4, "kg", 5, 12, "Made in-house", "", []],
    ["Salo (cured pork fat)", "Proteins", "Smoke/prep area", 1, "kg", 2, 5, "Made in-house", "", []],
    ["Pork shoulder (for smoking)", "Proteins", "Walk-in fridge", 6, "kg", 8, 18, "Restaurant Wholesale Co.", "RW-PS-KG", []],
    ["Chicken breast (chicken Kyiv)", "Proteins", "Walk-in fridge", 5, "kg", 6, 14, "Restaurant Wholesale Co.", "RW-CB-KG", []],
    ["Ground pork (fillings)", "Proteins", "Walk-in fridge", 4, "kg", 5, 12, "Restaurant Wholesale Co.", "RW-GP-KG", []],
    ["Beets", "Produce", "Walk-in fridge", 8, "kg", 8, 20, "Valley Produce", "VP-BT-KG", []],
    ["Green cabbage", "Produce", "Walk-in fridge", 6, "kg", 6, 14, "Valley Produce", "VP-CB-KG", []],
    ["Potatoes", "Produce", "Dry store", 15, "kg", 12, 30, "Valley Produce", "VP-PT-KG", []],
    ["Yellow onions", "Produce", "Dry store", 10, "kg", 8, 20, "Valley Produce", "VP-YO-KG", []],
    ["Carrots", "Produce", "Walk-in fridge", 4, "kg", 4, 10, "Valley Produce", "VP-CA-KG", []],
    ["Fresh dill", "Produce", "Walk-in fridge", 6, "bunches", 6, 14, "Valley Produce", "VP-DL-BN", []],
    ["Sour cream", "Dairy & Eggs", "Walk-in fridge", 6, "1 L tubs", 8, 18, "Dairyland Direct", "DD-SC-1L", []],
    ["Butter, unsalted", "Dairy & Eggs", "Walk-in fridge", 8, "blocks", 8, 20, "Dairyland Direct", "DD-BU-454", []],
    ["Eggs, large", "Dairy & Eggs", "Walk-in fridge", 4, "flats of 30", 4, 10, "Dairyland Direct", "DD-EG-30", []],
    ["Farmer's cheese (nalysnyky & varenyky)", "Dairy & Eggs", "Walk-in fridge", 3, "kg", 4, 9, "Dairyland Direct", "DD-FC-KG", []],
    ["All-purpose flour (dough)", "Pantry & Dry Goods", "Dry store", 3, "10 kg bags", 3, 7, "Restaurant Wholesale Co.", "RW-FL-10", ["Contains gluten"]],
    ["Buckwheat groats", "Pantry & Dry Goods", "Dry store", 4, "kg", 4, 10, "Restaurant Wholesale Co.", "RW-BW-KG", []],
    ["Long-grain rice", "Pantry & Dry Goods", "Dry store", 5, "kg", 5, 12, "Restaurant Wholesale Co.", "RW-RC-KG", ["Gluten-free"]],
    ["Dried mushrooms", "Pantry & Dry Goods", "Dry store", 2, "packs", 2, 5, "Restaurant Wholesale Co.", "RW-DM-PK", []],
    ["Spice jars (bay, allspice, peppercorn)", "Pantry & Dry Goods", "Dry store", 5, "jars", 4, 10, "Restaurant Wholesale Co.", "RW-SP-JR", []],
    ["Sunflower oil", "Pantry & Dry Goods", "Kitchen", 3, "3 L jugs", 3, 7, "Restaurant Wholesale Co.", "RW-SO-3L", []],
    ["Homemade liqueur, fruit — 750 mL", "Bar & Beverage", "Bar", 3, "bottles", 3, 8, "Made in-house", "", []],
    ["Homemade liqueur, honey — 750 mL", "Bar & Beverage", "Bar", 2, "bottles", 3, 8, "Made in-house", "", []],
    ["House vodka 1.14 L", "Bar & Beverage", "Bar", 3, "bottles", 4, 10, "Liquor Wholesale", "LW-VO-114", []],
    ["Draught lager — keg", "Bar & Beverage", "Bar", 1, "kegs", 2, 4, "Brewery Direct", "BD-LG-KG", ["Contains gluten"]],
    ["House red wine 750 mL", "Bar & Beverage", "Bar", 6, "bottles", 8, 20, "Wine Merchant", "WM-HR-750", []],
    ["House white wine 750 mL", "Bar & Beverage", "Bar", 6, "bottles", 8, 20, "Wine Merchant", "WM-HW-750", []],
    ["Takeout containers, large", "Packaging & Takeout", "Front of house", 90, "containers", 120, 300, "PackRight", "PR-TC-LG", []],
    ["Paper bags", "Packaging & Takeout", "Front of house", 120, "bags", 150, 350, "PackRight", "PR-PB-01", []],
    ["Paper napkins", "Packaging & Takeout", "Front of house", 8, "packs", 6, 20, "PackRight", "PR-NP-05", []],
    ["Dish soap, commercial", "Cleaning", "Kitchen", 2, "4 L jugs", 2, 6, "CleanSource", "CS-DS-4L", []],
    ["Sanitizer, food-contact", "Cleaning", "Kitchen", 1, "bottles", 3, 8, "CleanSource", "CS-SF-01", []],
    ["Degreaser spray", "Cleaning", "Kitchen", 1, "bottles", 2, 5, "CleanSource", "CS-DG-750", []],
    ["Paper towel rolls", "Cleaning", "Dry store", 10, "rolls", 10, 30, "CleanSource", "CS-PT-06", []]
  ],
  sources: [
    { label: "OpenTable — Barrel House Korchma, Toronto", url: "https://www.opentable.ca/restaurant/profile/1233013?ref=16423" },
    { label: "Uber Eats — Barrel House Korchma (Toronto) menu", url: "https://www.ubereats.com/ca/store/barrel-house-korchma-toronto/tXsc3whvREC04A-sWilJkw" },
    { label: "TasteToronto — the family behind Barrel House Korchma", url: "https://www.tastetoronto.com/stories/a-family-is-making-their-mark-in-toronto-by-opening-a-restaurant-in-honour-of-their-ukrainian-heritage" },
  ],
};

// ---- Sample: Kitchen On Sixth (Derek, 2026-12-07) ---------------
// A sample Independent Restaurant business modelled on a real
// independent casual restaurant at 2976 Lake Shore Blvd W,
// drafted in Business-Templates.md and checked against its
// public menu (sources below). Open Wednesday to Sunday only —
// the closed Monday/Tuesday shapes the weekly order cycle, and
// fresh ordering is need-based, tied to the weekly specials
// (Thursday oysters, Sunday roast). The starter items are
// EXAMPLES drawn from the public 96-item menu and full bar —
// sample data only: no real stock counts.
export const KITCHEN_ON_SIXTH_PROFILE: BitCuratedProfile = {
  businessName: "Kitchen On Sixth",
  businessType: "Independent Restaurant",
  location: "2976 Lake Shore Blvd W, Etobicoke",
  about:
    "Independent casual restaurant on Lake Shore Blvd W in Etobicoke with a 96-item menu — brunch, lunch, entrées and handhelds — and a full bar. Open Wednesday to Sunday only (Wed–Fri 11 a.m.–9 p.m., Sat–Sun 9 a.m.–9 p.m.; closed Monday and Tuesday), which shapes the whole weekly order cycle.",
  highlights: [
    "Weekly specials rhythm: Wednesday burger + beer, Thursday buck-a-shuck oysters from 4 p.m. until they run out, Friday fish & chips, Sunday British roast (limited plates).",
    "Full bar: cocktails (espresso martini, Caesars, mimosas), draught (Guinness, GLB, Thornbury), tall cans, and red and white wine lists.",
    "Hybrid counting: pars for closed and dry stock; weight for in-use items; tenths for open bottles and kegs; fresh ordering is need-based, tied to the specials (oysters for Thursday, roast quantities for Sunday).",
    "Sample business: the starter items are examples drawn from the public menu — no real stock counts; theirs to set after a first count.",
  ],
  areas: ["Kitchen", "Bar", "Dry store", "Walk-in fridge", "Freezer", "Front of house", "Dish pit"],
  categories: ["Proteins", "Produce", "Dairy & Eggs", "Pantry & Dry Goods", "Bar & Beverage", "Packaging & Takeout", "Cleaning"],
  freezers: ["Freezer"],
  colors: {
    "Proteins": "#538d66",
    "Produce": "#a18449",
    "Dairy & Eggs": "#b0614f",
    "Pantry & Dry Goods": "#5d7d9d",
    "Bar & Beverage": "#876da1",
    "Packaging & Takeout": "#478a81",
    "Cleaning": "#538d66",
  },
  items: [
    ["British bangers", "Proteins", "Walk-in fridge", 5, "kg", 6, 14, "Restaurant Wholesale Co.", "RW-BG-KG", []],
    ["Peameal bacon", "Proteins", "Walk-in fridge", 4, "kg", 5, 12, "Restaurant Wholesale Co.", "RW-PM-KG", []],
    ["Ground beef (burgers & meatloaf)", "Proteins", "Walk-in fridge", 6, "kg", 8, 18, "Restaurant Wholesale Co.", "RW-GB-KG", []],
    ["Chicken breast", "Proteins", "Walk-in fridge", 5, "kg", 6, 14, "Restaurant Wholesale Co.", "RW-CB-KG", []],
    ["Haddock fillets (fish & chips)", "Proteins", "Walk-in fridge", 4, "kg", 6, 14, "Harbour Seafood", "HS-HD-KG", []],
    ["Fresh oysters (Thursday special)", "Proteins", "Walk-in fridge", 6, "dozen", 4, 12, "Harbour Seafood", "HS-OY-DZ", ["Weekly special"]],
    ["Roast beef joint (Sunday roast)", "Proteins", "Walk-in fridge", 2, "kg", 3, 8, "Restaurant Wholesale Co.", "RW-RB-KG", ["Weekly special"]],
    ["Mahi-mahi fillets", "Proteins", "Walk-in fridge", 0, "kg", 3, 8, "Harbour Seafood", "HS-MM-KG", []],
    ["Russet potatoes (house-cut fries)", "Produce", "Dry store", 18, "kg", 15, 35, "Valley Produce", "VP-RP-KG", []],
    ["Romaine lettuce", "Produce", "Walk-in fridge", 3, "cases", 3, 8, "Valley Produce", "VP-RL-CS", []],
    ["Roma tomatoes", "Produce", "Walk-in fridge", 5, "kg", 6, 14, "Valley Produce", "VP-RT-KG", []],
    ["Yellow onions", "Produce", "Dry store", 10, "kg", 8, 20, "Valley Produce", "VP-YO-KG", []],
    ["Fresh lemons", "Produce", "Walk-in fridge", 2, "kg", 3, 8, "Valley Produce", "VP-LE-KG", []],
    ["Mushrooms", "Produce", "Walk-in fridge", 3, "kg", 4, 9, "Valley Produce", "VP-MU-KG", []],
    ["Eggs, large", "Dairy & Eggs", "Walk-in fridge", 5, "flats of 30", 5, 12, "Dairyland Direct", "DD-EG-30", []],
    ["Butter, unsalted", "Dairy & Eggs", "Walk-in fridge", 8, "blocks", 8, 20, "Dairyland Direct", "DD-BU-454", []],
    ["Whole milk 4 L", "Dairy & Eggs", "Walk-in fridge", 3, "jugs", 4, 10, "Dairyland Direct", "DD-WM-4L", []],
    ["Sliced cheddar", "Dairy & Eggs", "Walk-in fridge", 3, "kg", 4, 9, "Dairyland Direct", "DD-CH-KG", []],
    ["Whipping cream", "Dairy & Eggs", "Walk-in fridge", 4, "1 L cartons", 6, 12, "Dairyland Direct", "DD-WC-1L", []],
    ["All-purpose flour", "Pantry & Dry Goods", "Dry store", 2, "10 kg bags", 3, 6, "Restaurant Wholesale Co.", "RW-FL-10", ["Contains gluten"]],
    ["Fish batter mix", "Pantry & Dry Goods", "Dry store", 4, "kg", 5, 12, "Restaurant Wholesale Co.", "RW-FB-KG", ["Contains gluten"]],
    ["Coffee beans", "Pantry & Dry Goods", "Dry store", 3, "1 kg bags", 4, 10, "Bridgehead Wholesale", "BH-CB-100", []],
    ["Granulated sugar", "Pantry & Dry Goods", "Dry store", 5, "2 kg bags", 4, 10, "Restaurant Wholesale Co.", "RW-SU-02", []],
    ["Breakfast tea", "Pantry & Dry Goods", "Dry store", 2, "boxes", 2, 5, "Bridgehead Wholesale", "BH-TE-BX", []],
    ["Guinness — keg", "Bar & Beverage", "Bar", 1, "kegs", 2, 4, "Brewery Direct", "BD-GU-KG", ["Contains gluten"]],
    ["Craft lager (GLB) — keg", "Bar & Beverage", "Bar", 1, "kegs", 2, 4, "Brewery Direct", "BD-GLB-KG", ["Contains gluten"]],
    ["Thornbury cider — keg", "Bar & Beverage", "Bar", 1, "kegs", 1, 3, "Brewery Direct", "BD-TH-KG", []],
    ["House vodka 1.14 L", "Bar & Beverage", "Bar", 3, "bottles", 4, 10, "Liquor Wholesale", "LW-VO-114", []],
    ["Coffee liqueur (espresso martini)", "Bar & Beverage", "Bar", 2, "750 mL bottles", 2, 5, "Liquor Wholesale", "LW-CL-750", []],
    ["Tomato clam juice (Caesars)", "Bar & Beverage", "Bar", 8, "bottles", 10, 24, "Beverage Wholesale", "BW-TC-1L", []],
    ["Prosecco (mimosas)", "Bar & Beverage", "Bar", 5, "bottles", 6, 14, "Wine Merchant", "WM-PR-750", []],
    ["House red wine 750 mL", "Bar & Beverage", "Bar", 6, "bottles", 8, 20, "Wine Merchant", "WM-HR-750", []],
    ["House white wine 750 mL", "Bar & Beverage", "Bar", 6, "bottles", 8, 20, "Wine Merchant", "WM-HW-750", []],
    ["Takeout containers, large", "Packaging & Takeout", "Front of house", 100, "containers", 130, 350, "PackRight", "PR-TC-LG", []],
    ["Paper bags", "Packaging & Takeout", "Front of house", 120, "bags", 150, 350, "PackRight", "PR-PB-01", []],
    ["Paper napkins", "Packaging & Takeout", "Front of house", 8, "packs", 6, 20, "PackRight", "PR-NP-05", []],
    ["Dish soap, commercial", "Cleaning", "Dish pit", 2, "4 L jugs", 2, 6, "CleanSource", "CS-DS-4L", []],
    ["Dishwasher detergent, commercial", "Cleaning", "Dish pit", 1, "4 L jugs", 2, 5, "CleanSource", "CS-DW-4L", []],
    ["Sanitizer, food-contact", "Cleaning", "Kitchen", 1, "bottles", 3, 8, "CleanSource", "CS-SF-01", []],
    ["Degreaser spray", "Cleaning", "Kitchen", 1, "bottles", 2, 5, "CleanSource", "CS-DG-750", []],
    ["Paper towel rolls", "Cleaning", "Dry store", 10, "rolls", 10, 30, "CleanSource", "CS-PT-06", []]
  ],
  sources: [
    { label: "Kitchen On Sixth — full menu (96 items)", url: "https://kitchen-on-sixth.selbymenu.com/menu" },
    { label: "SkipTheDishes — Kitchen on Sixth, 2976 Lake Shore Blvd W", url: "https://www.skipthedishes.com/kitchen-on-sixth-lakeshore" },
  ],
};

/** Every curated profile offered on the Business profiles tab.
    EMPTY in the bare app (Derek, 2026-12-11): the profiles that
    used to be offered here — Ed's Real Scoop and the two Mimico
    restaurant samples (Barrel House Korchma, Kitchen On Sixth) —
    are specific to Derek's own copy and his pitching work, so a
    fresh install no longer offers them as one-tap businesses.
    A new owner sets up their OWN business through the setup
    questionnaire and the generic templates. The profile
    constants stay in this file because Derek's existing Ed's
    Real Scoop business is recognised by name (isEdsRealScoop)
    for its Analytics tab and production snapshot — that
    recognition keeps working for the business already stored
    in his copy; it creates nothing in a fresh install. */
export const BIT_CURATED_PROFILES: BitCuratedProfile[] = [];

export interface ManifestLine {
  name: string;
  cat: string;
  count: number;
  unit: string;
  par: number | null;
  supplier: string;
}

function splitDelimitedLine(line: string, delim: string): string[] {
  const out: string[] = []; let cur = ""; let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else inQ = false; }
      else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === delim) { out.push(cur.trim()); cur = ""; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}
export function parseManifestText(text: string): ManifestLine[] {
  const rawLines = String(text || "").split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length);
  if (!rawLines.length) return [];
  const first = rawLines[0] ?? "";
  const delim = first.includes("\t") ? "\t" : first.includes(",") ? "," : (first.includes(";") ? ";" : null);
  if (!delim) {
    return rawLines.map((name): ManifestLine => ({ name: name.replace(/^[-•*\d.)\s]+/, "").trim(), cat: "", count: 1, unit: "units", par: null, supplier: "" })).filter((r) => r.name);
  }
  const rowsRaw = rawLines.map((l) => splitDelimitedLine(l, delim));
  const headerCells = (rowsRaw[0] ?? []).map((c) => c.toLowerCase());
  const known = ["name","item","product","category","cat","group","count","quantity","qty","stock","on hand","on-hand","unit","units","par","supplier","vendor"];
  const isHeader = headerCells.some((c) => known.includes(c)) && headerCells.some((c) => ["name","item","product"].includes(c));
  let idx: { name: number; cat: number; count: number; unit: number; par: number; supplier: number } | null = null; let dataRows = rowsRaw;
  if (isHeader) {
    const ix = { name: -1, cat: -1, count: -1, unit: -1, par: -1, supplier: -1 };
    headerCells.forEach((c, i) => {
      if (["name","item","product"].includes(c)) ix.name = i;
      else if (["category","cat","group"].includes(c)) ix.cat = i;
      else if (["count","quantity","qty","stock","on hand","on-hand"].includes(c)) ix.count = i;
      else if (["unit","units"].includes(c)) ix.unit = i;
      else if (c === "par") ix.par = i;
      else if (["supplier","vendor"].includes(c)) ix.supplier = i;
    });
    idx = ix;
    dataRows = rowsRaw.slice(1);
  }
  const out: ManifestLine[] = [];
  for (const cells of dataRows) {
    if (!cells.length || !cells.join("").trim()) continue;
    let r: ManifestLine;
    if (idx) {
      r = { name: cells[idx.name] || "", cat: idx.cat >= 0 ? (cells[idx.cat] || "") : "", count: idx.count >= 0 ? (parseInt(cells[idx.count] ?? "", 10) || 1) : 1, unit: idx.unit >= 0 ? (cells[idx.unit] || "units") : "units", par: idx.par >= 0 ? (parseInt(cells[idx.par] ?? "", 10) || null) : null, supplier: idx.supplier >= 0 ? (cells[idx.supplier] || "") : "" };
    } else if (cells.length >= 2 && /^\d+$/.test((cells[1] ?? "").trim())) {
      r = { name: cells[0] || "", cat: "", count: parseInt(cells[1] ?? "", 10) || 1, unit: cells[2] || "units", par: null, supplier: cells[3] || "" };
    } else {
      r = { name: cells[0] || "", cat: cells[1] || "", count: cells[2] != null && cells[2] !== "" ? (parseInt(cells[2], 10) || 1) : 1, unit: cells[3] || "units", par: cells[4] ? (parseInt(cells[4], 10) || null) : null, supplier: cells[5] || "" };
    }
    r.name = String(r.name || "").trim(); r.cat = String(r.cat || "").trim(); r.unit = String(r.unit || "units").trim() || "units";
    r.count = Math.max(0, Math.floor(Number(r.count) || 0));
    if (r.name) out.push(r);
  }
  return out;
}
