import React, { createContext, useContext, useState, useEffect } from "react";

type Language = "en" | "te";

// Comprehensive English & Telugu Translation Dictionary for Devakusuma Farm OS
export const translations = {
  en: {
    // Header & General Navigation
    nurseryTitle: "Devakusuma Nursery Gardens",
    farmOs: "Farm OS",
    dashboard: "Dashboard",
    inventory: "Inventory",
    purchase: "Purchase",
    sales: "Sales",
    expenses: "Expenses",
    settings: "Settings",
    signOut: "Sign Out",
    switchOperator: "Sign Out / Switch Operator",
    operator: "Operator",
    resetDemo: "Reset Demo Seeds",
    finishedEditing: "Finished Editing",
    allRightsReserved: "Devakusuma Nursery Gardens © 2026. All rights reserved.",
    kadiyamEst: "Kadiyam, India • Est. 1977",
    
    // Language Tab labels
    settingsTitle: "Nursery Settings & Controls",
    settingsSubtitle: "Configure local configurations, modify system language, and manage branding display parameters.",
    selectLanguage: "Select System Language",
    english: "English (Default)",
    telugu: "Telugu (తెలుగు)",
    currentLanguage: "Current Language",
    activeOperator: "Active Operator Settings",
    brandingTitle: "Nursery Branding",
    brandingSubtitle: "Authorized operators can customize display parameters.",
    memberDisplayPictures: "Member Display Pictures",
    selectOperatorAccount: "Select Operator Account:",
    clickOrDragPortrait: "Click or drag portrait photo",
    clearPortrait: "Clear portrait & fallback to color badge",
    safeLimits: "PNG, JPG, or WebP (optimal square photo)",
    systemBrandingText: "To preserve visual brand alignment with the simple neon design directive, the master logo upload has been locked. The elegant neon glowing botanical sprout is rendered dynamically on all screens.",

    // Dashboard View Labels
    dashboardOverview: "Nursery Financial & Analytics Overview",
    todayMetrics: "Today's Ledger",
    todaySales: "Today's Sales",
    sevenDayRevenue: "7-Day Revenue",
    monthlyEarnings: "Monthly Sales",
    annualRevenue: "Annual Sales",
    financialPerformance: "Interactive Financial Performance (2026)",
    compareIncoming: "Compare incoming revenue, stock procurements, and standalone expenses side-by-side.",
    salesOut: "Sales (Out)",
    procurementIn: "Procurement (In)",
    expensesOut: "Expenses (Out)",
    seasonalCropInflow: "Seasonal Crop Inflow",
    realCustomerDemand: "Real customer demand split by botanical peak harvest cycles.",
    summer: "Summer",
    monsoon: "Monsoon",
    winter: "Winter",
    spring: "Spring",
    contribution: "Contribution",
    details: "Details",
    procure: "Procure",
    operate: "Operate",
    net: "Net",
    todaysActivity: "Today's Botanical Transaction Feed",
    searchTransactions: "Search by customer, supplier, item description...",
    allTypes: "All Types",
    onlySales: "Only Sales",
    onlyPurchases: "Only Purchases",
    onlyExpenses: "Only Expenses",
    editTransaction: "Edit Transaction Record",
    deleteConfirmation: "Are you sure you want to delete this record? This will adjust your inventory stock accordingly.",
    noTransactions: "No transaction history recorded on this target date.",
    
    // Inventory View Labels
    inventoryCatalog: "Nursery Inventory & Stock Catalog",
    searchPlants: "Search botanical varieties, sizes, or stock status...",
    addPlant: "Add New Botanical Variety",
    plantName: "Plant Name",
    plantSize: "Plant Size",
    stockAvailable: "Stock Available",
    sellingPrice: "Selling Price (₹)",
    mrp: "MRP / Price",
    addVarietyButton: "Add Variety to Inventory",
    excelBulkImport: "Excel / CSV Bulk Catalog Import",
    pasteCsvRows: "Paste CSV or Tab-Separated values directly from Excel:",
    importButton: "Import Dynamic Catalog",
    overwriteStock: "Overwrite existing stock count",
    addToStock: "Add to existing stock count",
    liveCatalogTable: "Live Botanical Inventory Master List",
    selectAll: "Select All",
    deleteSelected: "Delete Selected Varieties",
    lowStockWarning: "Low Stock Alert",
    inStock: "In Stock",
    outOfStock: "Out of Stock",
    action: "Action",
    editPlantDetails: "Edit Plant Details",
    restock: "Procure Stock",

    // Purchase View Labels
    purchaseProcurement: "Procurements & Wholesale Orders",
    recordPurchase: "Record Wholesale Botanical Procurement",
    supplierName: "Supplier Name",
    quantityPurchased: "Quantity Purchased",
    costPerUnit: "Cost Per Unit (₹)",
    totalCost: "Total Purchase Cost",
    targetSellingPrice: "Target Selling Price for New Plants (₹)",
    recordOrderButton: "Record Procurement & Add to Stock",
    recentProcurements: "Wholesale Procurement Ledger Log",
    purchaseDate: "Purchase Date",
    noPurchasesYet: "No procurement orders have been registered yet.",

    // Sales View Labels
    salesInvoicing: "Client Invoicing & Retail Sales Desk",
    newInvoice: "Draft New Retail Invoice",
    customerName: "Customer Name",
    date: "Date",
    invoiceItemSearch: "Search variety to sell...",
    invoiceItemsList: "Invoice Items Draft",
    quantityToSell: "Quantity to Sell",
    discountMrp: "Discount MRP (Optional)",
    totalAmount: "Total Amount",
    generateInvoice: "Register Sale & Print PDF Receipt",
    salesLedger: "Retail Sales Transaction Ledger",
    invoiceNum: "Invoice #",
    totalValue: "Total Value",
    printPdf: "Print PDF Receipt",
    noSalesYet: "No sales invoices registered yet.",

    // Expenses View Labels
    expensesManagement: "Nursery Operational Expenses Desk",
    recordExpense: "Record New Operational Expense",
    expenseDate: "Date",
    amount: "Amount (₹)",
    paidTo: "Paid To (Recipient)",
    category: "Category",
    subcategory: "Subcategory",
    paymentMode: "Payment Mode",
    description: "Expense Description",
    addCategory: "Add Custom Category",
    newCategoryName: "New Category Name",
    addSubcategory: "Add Custom Subcategory",
    selectCategory: "Select Parent Category",
    newSubcategoryName: "New Subcategory Name",
    expensesLedger: "Operating Expense Transaction Ledger",
    noExpensesYet: "No operational expenses registered yet.",
    other: "Other"
  },
  te: {
    // Header & General Navigation
    nurseryTitle: "దేవకుసుమ నర్సరీ గార్డెన్స్",
    farmOs: "ఫార్మ్ OS",
    dashboard: "డాష్‌బోర్డ్",
    inventory: "ఇన్వెంటరీ",
    purchase: "కొనుగోళ్లు",
    sales: "అమ్మకాలు",
    expenses: "ఖర్చులు",
    settings: "సెట్టింగులు",
    signOut: "లాగ్ అవుట్",
    switchOperator: "లాగ్ అవుట్ / ఆపరేటర్ మార్చండి",
    operator: "ఆపరేటర్",
    resetDemo: "డెమో డేటాను రీసెట్ చేయండి",
    finishedEditing: "పూర్తయింది",
    allRightsReserved: "దేవకుసుమ నర్సరీ గార్డెన్స్ © 2026. సర్వ హక్కులూ ప్రత్యేకించబడినవి.",
    kadiyamEst: "కడియం, భారతదేశం • స్థాపన: 1977",
    
    // Language Tab labels
    settingsTitle: "నర్సరీ సెట్టింగులు & నియంత్రణలు",
    settingsSubtitle: "స్థానిక కాన్ఫిగరేషన్‌లను కాన్ఫిగర్ చేయండి, సిస్టమ్ భాషను సవరించండి మరియు బ్రాండింగ్ ప్రదర్శన పారామితులను నిర్వహించండి.",
    selectLanguage: "సిస్టమ్ భాషను ఎంచుకోండి",
    english: "ఇంగ్లీష్ (English)",
    telugu: "తెలుగు (Telugu)",
    currentLanguage: "ప్రస్తుత భాష",
    activeOperator: "సక్రియ ఆపరేటర్ సెట్టింగులు",
    brandingTitle: "నర్సరీ బ్రాండింగ్",
    brandingSubtitle: "అధికారిక ఆపరేటర్లు డిస్ప్లే పారామితులను ఇక్కడ అనుకూలీకరించవచ్చు.",
    memberDisplayPictures: "సభ్యుల ప్రదర్శన చిత్రాలు",
    selectOperatorAccount: "ఆపరేటర్ ఖాతాను ఎంచుకోండి:",
    clickOrDragPortrait: "ఫోటోను క్లిక్ చేయండి లేదా ఇక్కడకు లాగండి",
    clearPortrait: "చిత్రాన్ని తొలగించి, రంగు బ్యాడ్జ్‌కి తిరిగి వెళ్ళండి",
    safeLimits: "PNG, JPG, లేదా WebP (సరైన చదరపు ఫోటో)",
    systemBrandingText: "సాధారణ నియాన్ ప్లాంట్ స్ప్రౌట్ లోగో డైరెక్టివ్‌తో దృశ్య బ్రాండ్ అమరికను నిర్వహించడానికి, మాస్టర్ లోగో అప్‌లోడ్ లాక్ చేయబడింది. సొగసైన నియాన్ గ్లోయింగ్ బొటానికల్ మొలక అన్ని స్క్రీన్‌లలో డైనమిక్‌గా ప్రదర్శించబడుతుంది.",

    // Dashboard View Labels
    dashboardOverview: "నర్సరీ ఆర్థిక & విశ్లేషణల అవలోకనం",
    todayMetrics: "ఈరోజు లెడ్జర్",
    todaySales: "ఈరోజు అమ్మకాలు",
    sevenDayRevenue: "7-రోజుల ఆదాయం",
    monthlyEarnings: "నెలవారీ అమ్మకాలు",
    annualRevenue: "వార్షిక అమ్మకాలు",
    financialPerformance: "ఇంటరాక్టివ్ ఆర్థిక పనితీరు (2026)",
    compareIncoming: "ఆదాయం, స్టాక్ కొనుగోళ్లు మరియు ఖర్చులను పక్కపక్కనే పోల్చి చూడండి.",
    salesOut: "అమ్మకాలు (ఔట్)",
    procurementIn: "కొనుగోళ్లు (ఇన్)",
    expensesOut: "ఖర్చులు (ఔట్)",
    seasonalCropInflow: "కాలానుగుణ పంట ప్రవాహం",
    realCustomerDemand: "వాస్తవ కస్టమర్ డిమాండ్ కాలానుగుణ పంట చక్రాల ఆధారంగా విభజించబడింది.",
    summer: "వేసవి కాలం (Summer)",
    monsoon: "వర్షాకాలం (Monsoon)",
    winter: "చలికాలం (Winter)",
    spring: "వసంత కాలం (Spring)",
    contribution: "వాటా",
    details: "వివరాలు",
    procure: "కొనుగోళ్లు",
    operate: "ఖర్చులు",
    net: "నికర లాభం/నష్టం",
    todaysActivity: "ఈరోజు లావాదేవీల ఫీడ్",
    searchTransactions: "కస్టమర్, సప్లయర్, వస్తువు వివరణ ద్వారా వెతకండి...",
    allTypes: "అన్ని లావాదేవీలు",
    onlySales: "అమ్మకాలు మాత్రమే",
    onlyPurchases: "కొనుగోళ్లు మాత్రమే",
    onlyExpenses: "ఖర్చులు మాత్రమే",
    editTransaction: "లావాదేవీ రికార్డును సవరించండి",
    deleteConfirmation: "మీరు నిజంగా ఈ రికార్డును తొలగించాలనుకుంటున్నారా? దీనివల్ల మీ ఇన్వెంటరీ స్టాక్ తదనుగుణంగా సర్దుబాటు చేయబడుతుంది.",
    noTransactions: "ఈ తేదీన ఎటువంటి లావాదేవీల చరిత్ర నమోదు కాలేదు.",
    
    // Inventory View Labels
    inventoryCatalog: "నర్సరీ ఇన్వెంటరీ & స్టాక్ కాటలాగ్",
    searchPlants: "మొక్కల రకాలు, సైజులు లేదా స్టాక్ స్థితి ద్వారా వెతకండి...",
    addPlant: "కొత్త మొక్కల రకాన్ని చేర్చండి",
    plantName: "మొక్క పేరు",
    plantSize: "మొక్క సైజు",
    stockAvailable: "అందుబాటులో ఉన్న స్టాక్",
    sellingPrice: "అమ్మకపు ధర (₹)",
    mrp: "ధర / MRP",
    addVarietyButton: "మొక్క రకాన్ని ఇన్వెంటరీలో చేర్చు",
    excelBulkImport: "Excel / CSV బల్క్ కాటలాగ్ ఇంపోర్ట్",
    pasteCsvRows: "Excel నుండి నేరుగా కాపీ చేసిన CSV లేదా ట్యాబ్-వేరు చేసిన విలువలను ఇక్కడ పేస్ట్ చేయండి:",
    importButton: "డైనమిక్ కాటలాగ్ ఇంపోర్ట్ చేయి",
    overwriteStock: "ప్రస్తుతం ఉన్న స్టాక్ స్థానంలో ఈ విలువను భర్తీ చేయి",
    addToStock: "ప్రస్తుతం ఉన్న స్టాక్‌కు దీనిని జోడించు",
    liveCatalogTable: "లైవ్ బొటానికల్ ఇన్వెంటరీ మాస్టర్ లిస్ట్",
    selectAll: "అన్నీ ఎంచుకోండి",
    deleteSelected: "ఎంచుకున్న రకాలను తొలగించండి",
    lowStockWarning: "తక్కువ స్టాక్ హెచ్చరిక",
    inStock: "స్టాక్ ఉంది",
    outOfStock: "స్టాక్ లేదు",
    action: "చర్య",
    editPlantDetails: "మొక్క వివరాలను సవరించండి",
    restock: "స్టాక్ కొనుగోలు చేయి",

    // Purchase View Labels
    purchaseProcurement: "కొనుగోళ్లు & హోల్‌సేల్ ఆర్డర్లు",
    recordPurchase: "హోల్‌సేల్ బొటానికల్ కొనుగోలును నమోదు చేయండి",
    supplierName: "సప్లయర్ (సరఫరాదారు) పేరు",
    quantityPurchased: "కొనుగోలు చేసిన పరిమాణం",
    costPerUnit: "యూనిట్ ధర (₹)",
    totalCost: "మొత్తం కొనుగోలు ఖర్చు",
    targetSellingPrice: "కొత్త మొక్కల లక్ష్య అమ్మకపు ధర (₹)",
    recordOrderButton: "కొనుగోలును నమోదు చేసి స్టాక్‌కు జోడించు",
    recentProcurements: "హోల్‌సేల్ కొనుగోలు లెడ్జర్ లాగ్",
    purchaseDate: "కొనుగోలు తేదీ",
    noPurchasesYet: "ఇంకా ఎటువంటి కొనుగోలు ఆర్డర్లు నమోదు చేయబడలేదు.",

    // Sales View Labels
    salesInvoicing: "కస్టమర్ ఇన్‌వాయిసింగ్ & రిటైల్ సేల్స్ డెస్క్",
    newInvoice: "కొత్త రిటైల్ ఇన్‌వాయిస్ రాయండి",
    customerName: "కస్టమర్ పేరు",
    date: "తేదీ",
    invoiceItemSearch: "అమ్మడానికి మొక్కల రకాలను వెతకండి...",
    invoiceItemsList: "ఇన్‌వాయిస్ ఐటెమ్‌ల డ్రాఫ్ట్",
    quantityToSell: "అమ్మాల్సిన పరిమాణం",
    discountMrp: "డిస్కౌంట్ MRP (ఐచ్ఛికం)",
    totalAmount: "మొత్తం విలువ",
    generateInvoice: "అమ్మకాన్ని నమోదు చేసి PDF రశీదును ముద్రించండి",
    salesLedger: "రిటైల్ సేల్స్ లావాదేవీల లెడ్జర్",
    invoiceNum: "ఇన్‌వాయిస్ #",
    totalValue: "మొత్తం విలువ",
    printPdf: "PDF రశీదు ప్రింట్ చేయి",
    noSalesYet: "ఇంకా ఎటువంటి అమ్మకాల ఇన్‌వాయిస్‌లు నమోదు కాలేదు.",

    // Expenses View Labels
    expensesManagement: "నర్సరీ నిర్వహణ ఖర్చుల డెస్క్",
    recordExpense: "కొత్త నిర్వహణ ఖర్చును నమోదు చేయండి",
    expenseDate: "ఖర్చు తేదీ",
    amount: "మొత్తం (₹)",
    paidTo: "చెల్లించిన వ్యక్తి (స్వీకర్త)",
    category: "వర్గం",
    subcategory: "ఉపవర్గం",
    paymentMode: "చెల్లింపు విధానం",
    description: "ఖర్చు వివరాలు",
    addCategory: "కొత్త వర్గాన్ని జోడించు",
    newCategoryName: "కొత్త వర్గం పేరు",
    addSubcategory: "కొత్త ఉపవర్గాన్ని జోడించు",
    selectCategory: "పేరెంట్ వర్గాన్ని ఎంచుకోండి",
    newSubcategoryName: "కొత్త ఉపవర్గం పేరు",
    expensesLedger: "నిర్వహణ ఖర్చుల లావాదేవీల లెడ్జర్",
    noExpensesYet: "ఇంకా ఎటువంటి నిర్వహణ ఖర్చులు నమోదు కాలేదు.",
    other: "ఇతర చెల్లింపు"
  }
};

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: keyof typeof translations["en"]) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<Language>(() => {
    return (localStorage.getItem("devakusuma_language") as Language) || "en";
  });

  const setLanguage = (lang: Language) => {
    setLanguageState(lang);
    localStorage.setItem("devakusuma_language", lang);
  };

  const t = (key: keyof typeof translations["en"]): string => {
    const currentTranslations = translations[language] || translations["en"];
    return currentTranslations[key] || translations["en"][key] || key;
  };

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error("useLanguage must be used within a LanguageProvider");
  }
  return context;
}
