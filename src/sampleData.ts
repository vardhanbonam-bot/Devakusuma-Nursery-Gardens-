import { InventoryItem, PurchaseRecord, SalesRecord, ExpenseRecord } from "./types";

/**
 * DEMO SANDBOX DATASET ONLY
 * Never auto-seed these records into production LocalStorage or live Firestore collections.
 * Only loaded when the operator explicitly launches the isolated Demo Sandbox environment.
 */
export const INITIAL_INVENTORY: InventoryItem[] = [
  {
    id: "inv-rose",
    plantName: "Rose Plant (Red)",
    plantSize: "Medium",
    quantityAvailable: 450,
    sellingPrice: 85,
  },
  {
    id: "inv-mango",
    plantName: "Mango Graft (Alphonso)",
    plantSize: "Large",
    quantityAvailable: 120,
    sellingPrice: 350,
  },
  {
    id: "inv-jasmine",
    plantName: "Jasmine Creeper",
    plantSize: "Small",
    quantityAvailable: 310,
    sellingPrice: 60,
  },
  {
    id: "inv-coconut",
    plantName: "Coconut Sapling (TxD)",
    plantSize: "Large",
    quantityAvailable: 80,
    sellingPrice: 180,
  },
  {
    id: "inv-hibiscus",
    plantName: "Hibiscus (Chinese Red)",
    plantSize: "Medium",
    quantityAvailable: 280,
    sellingPrice: 70,
  },
  {
    id: "inv-basil",
    plantName: "Holy Basil (Tulsi)",
    plantSize: "Small",
    quantityAvailable: 600,
    sellingPrice: 35,
  },
  {
    id: "inv-palm",
    plantName: "Bamboo Palm",
    plantSize: "Large",
    quantityAvailable: 90,
    sellingPrice: 250,
  },
  {
    id: "inv-fern",
    plantName: "Fern (Nephrolepis)",
    plantSize: "Medium",
    quantityAvailable: 150,
    sellingPrice: 75,
  }
];

export const INITIAL_PURCHASES: PurchaseRecord[] = [
  {
    id: "pur-1",
    purchaseDate: "2026-01-10",
    supplierName: "Venkata Green Wholesalers",
    plantName: "Rose Plant (Red)",
    plantSize: "Medium",
    quantityPurchased: 500,
    costPerUnit: 40,
    totalPurchaseCost: 20000,
  },
  {
    id: "pur-2",
    purchaseDate: "2026-02-15",
    supplierName: "Godavari Grafting Nursery",
    plantName: "Mango Graft (Alphonso)",
    plantSize: "Large",
    quantityPurchased: 200,
    costPerUnit: 150,
    totalPurchaseCost: 30000,
  },
  {
    id: "pur-3",
    purchaseDate: "2026-03-08",
    supplierName: "Krishna Valley Seeds",
    plantName: "Holy Basil (Tulsi)",
    plantSize: "Small",
    quantityPurchased: 1000,
    costPerUnit: 15,
    totalPurchaseCost: 15000,
  },
  {
    id: "pur-4",
    purchaseDate: "2026-05-12",
    supplierName: "Coastal Palms Co.",
    plantName: "Bamboo Palm",
    plantSize: "Large",
    quantityPurchased: 150,
    costPerUnit: 110,
    totalPurchaseCost: 16500,
  },
  {
    id: "pur-5",
    purchaseDate: "2026-06-20",
    supplierName: "Venkata Green Wholesalers",
    plantName: "Fern (Nephrolepis)",
    plantSize: "Medium",
    quantityPurchased: 300,
    costPerUnit: 35,
    totalPurchaseCost: 10500,
  }
];

export const INITIAL_SALES: SalesRecord[] = [
  {
    id: "sale-1",
    saleDate: "2026-01-18",
    customerName: "Raju Grand Farms",
    plantName: "Rose Plant (Red)",
    plantSize: "Medium",
    quantitySold: 120,
    sellingPrice: 85,
    totalSaleValue: 10200,
    invoiceNumber: "DKN-2026-001",
    items: [
      { plantName: "Rose Plant (Red)", size: "Medium", quantity: 120, sellingPrice: 85, mrpAtSale: 85 }
    ]
  },
  {
    id: "sale-2",
    saleDate: "2026-02-22",
    customerName: "Hotel Green Palace",
    plantName: "Bamboo Palm",
    plantSize: "Large",
    quantitySold: 30,
    sellingPrice: 250,
    totalSaleValue: 7500,
    invoiceNumber: "DKN-2026-002",
    items: [
      { plantName: "Bamboo Palm", size: "Large", quantity: 30, sellingPrice: 250, mrpAtSale: 250 }
    ]
  },
  {
    id: "sale-3",
    saleDate: "2026-03-14",
    customerName: "Kalyan Housing Society",
    plantName: "Mango Graft (Alphonso)",
    plantSize: "Large",
    quantitySold: 40,
    sellingPrice: 350,
    totalSaleValue: 14000,
    invoiceNumber: "DKN-2026-003",
    items: [
      { plantName: "Mango Graft (Alphonso)", size: "Large", quantity: 40, sellingPrice: 350, mrpAtSale: 350 }
    ]
  },
  {
    id: "sale-4",
    saleDate: "2026-03-29",
    customerName: "Priya Botanist",
    plantName: "Jasmine Creeper",
    plantSize: "Small",
    quantitySold: 150,
    sellingPrice: 60,
    totalSaleValue: 9000,
    invoiceNumber: "DKN-2026-004",
    items: [
      { plantName: "Jasmine Creeper", size: "Small", quantity: 150, sellingPrice: 60, mrpAtSale: 60 }
    ]
  },
  {
    id: "sale-5",
    saleDate: "2026-04-10",
    customerName: "Srinivas Tech Park",
    plantName: "Bamboo Palm",
    plantSize: "Large",
    quantitySold: 50,
    sellingPrice: 250,
    totalSaleValue: 12500,
    invoiceNumber: "DKN-2026-005",
    items: [
      { plantName: "Bamboo Palm", size: "Large", quantity: 50, sellingPrice: 250, mrpAtSale: 250 }
    ]
  },
  {
    id: "sale-6",
    saleDate: "2026-05-18",
    customerName: "Prasad Organics",
    plantName: "Holy Basil (Tulsi)",
    plantSize: "Small",
    quantitySold: 400,
    sellingPrice: 35,
    totalSaleValue: 14000,
    invoiceNumber: "DKN-2026-006",
    items: [
      { plantName: "Holy Basil (Tulsi)", size: "Small", quantity: 400, sellingPrice: 35, mrpAtSale: 35 }
    ]
  },
  {
    id: "sale-7",
    saleDate: "2026-06-12",
    customerName: "Green Aura Landscaping",
    plantName: "Coconut Sapling (TxD)",
    plantSize: "Large",
    quantitySold: 60,
    sellingPrice: 180,
    totalSaleValue: 10800,
    invoiceNumber: "DKN-2026-007",
    items: [
      { plantName: "Coconut Sapling (TxD)", size: "Large", quantity: 60, sellingPrice: 180, mrpAtSale: 180 }
    ]
  },
  {
    id: "sale-8",
    saleDate: "2026-06-25",
    customerName: "Ananya Garden Decor",
    plantName: "Rose Plant (Red)",
    plantSize: "Medium",
    quantitySold: 180,
    sellingPrice: 85,
    totalSaleValue: 15300,
    invoiceNumber: "DKN-2026-008",
    items: [
      { plantName: "Rose Plant (Red)", size: "Medium", quantity: 180, sellingPrice: 85, mrpAtSale: 85 }
    ]
  },
  {
    id: "sale-9",
    saleDate: "2026-07-05",
    customerName: "Vijay Grand Farms",
    plantName: "Hibiscus (Chinese Red)",
    plantSize: "Medium",
    quantitySold: 150,
    sellingPrice: 70,
    totalSaleValue: 10500,
    invoiceNumber: "DKN-2026-009",
    items: [
      { plantName: "Hibiscus (Chinese Red)", size: "Medium", quantity: 150, sellingPrice: 70, mrpAtSale: 70 }
    ]
  },
  {
    id: "sale-10",
    saleDate: "2026-07-11",
    customerName: "Surendra Bonam (Walk-in)",
    plantName: "Mango Graft (Alphonso)",
    plantSize: "Large",
    quantitySold: 10,
    sellingPrice: 350,
    totalSaleValue: 3500,
    invoiceNumber: "DKN-2026-010",
    items: [
      { plantName: "Mango Graft (Alphonso)", size: "Large", quantity: 10, sellingPrice: 350, mrpAtSale: 350 }
    ]
  }
];

export const INITIAL_EXPENSES: ExpenseRecord[] = [
  {
    id: "exp-1",
    date: "2026-01-15",
    category: "Utilities",
    subcategory: "Electricity",
    amount: 3200,
    paymentMode: "UPI",
    paidTo: "EPDCL Andhra Pradesh",
    description: "Nursery borewell pump electricity bill",
    createdAt: "2026-01-15T10:00:00.000Z",
    updatedAt: "2026-01-15T10:00:00.000Z",
  },
  {
    id: "exp-2",
    date: "2026-02-18",
    category: "Labour",
    subcategory: "Daily Wages",
    amount: 12000,
    paymentMode: "Cash",
    paidTo: "Nursery Farm Workers",
    description: "Pruning & sapling potting labour charges",
    createdAt: "2026-02-18T10:00:00.000Z",
    updatedAt: "2026-02-18T10:00:00.000Z",
  },
  {
    id: "exp-3",
    date: "2026-03-22",
    category: "Logistics",
    subcategory: "Diesel / Fuel",
    amount: 4500,
    paymentMode: "Cash",
    paidTo: "Sri Rama Auto Fuels",
    description: "Transport mini-truck diesel refuel",
    createdAt: "2026-03-22T10:00:00.000Z",
    updatedAt: "2026-03-22T10:00:00.000Z",
  },
  {
    id: "exp-4",
    date: "2026-05-15",
    category: "Consumables",
    subcategory: "Fertilizers",
    amount: 8500,
    paymentMode: "Net Banking",
    paidTo: "Coromandel Agro-Chemicals",
    description: "Organic manure & vermicompost bags",
    createdAt: "2026-05-15T10:00:00.000Z",
    updatedAt: "2026-05-15T10:00:00.000Z",
  },
  {
    id: "exp-5",
    date: "2026-06-28",
    category: "Logistics",
    subcategory: "Vehicle Repair",
    amount: 6000,
    paymentMode: "Cheque",
    paidTo: "Sri Lakshmi Motors",
    description: "Routine servicing for shipping vehicle",
    createdAt: "2026-06-28T10:00:00.000Z",
    updatedAt: "2026-06-28T10:00:00.000Z",
  },
  {
    id: "exp-6",
    date: "2026-07-11",
    category: "Utilities",
    subcategory: "Water Supply",
    amount: 1500,
    paymentMode: "UPI",
    paidTo: "Local Tanker Association",
    description: "Emergency water tankers for hot summer backup",
    createdAt: "2026-07-11T10:00:00.000Z",
    updatedAt: "2026-07-11T10:00:00.000Z",
  }
];

// Seasonal peak guidelines for plants
export const PLANT_PEAK_SEASONS: { [key: string]: string } = {
  "Rose Plant (Red)": "Winter & Spring",
  "Mango Graft (Alphonso)": "Summer",
  "Jasmine Creeper": "Summer",
  "Coconut Sapling (TxD)": "Monsoon",
  "Hibiscus (Chinese Red)": "Summer & Monsoon",
  "Holy Basil (Tulsi)": "Winter & Monsoon",
  "Bamboo Palm": "Spring",
  "Fern (Nephrolepis)": "Monsoon & Winter",
};
