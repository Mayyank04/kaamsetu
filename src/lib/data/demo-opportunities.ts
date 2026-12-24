/**
 * KAAMSETU — Synthetic Demonstration Work Opportunities
 *
 * STRICT POLICY:
 * - Used ONLY in Local Development (NODE_ENV !== 'production') or Isolated Demonstration Mode
 *   (KAAMSETU_DEPLOYMENT_ENV === 'demo' / Vercel preview sandbox).
 * - NEVER served as live production job listings.
 * - Scoped exclusively to authorized pilot zones (Guwahati Urban & Shillong Urban).
 * - Permanent constitutional invariant: platform_commission_amount = 0.00 on artisan wages.
 */

export interface WorkOpportunityListing {
  id: string;
  title: string;
  organizationName: string;
  tradeCategory: string;
  categorySlug: string;
  requiredSkills: string[];
  description: string;
  locationCity: string;
  locationDistrict: string;
  locationState: string;
  locationPincode: string;
  expectedDurationDays: number;
  dailyWageMin: number;
  dailyWageMax: number;
  paymentTerms: string;
  status: "open" | "matching" | "filled" | "closed";
  postedAt: string;
  isDemoRecord: boolean;
  minimumAgeYears: number;
  platformCommissionPercent: 0;
}

export const DEMO_WORK_OPPORTUNITIES: WorkOpportunityListing[] = [
  {
    id: "demo-opp-ghy-elec-01",
    title: "Residential 3-Phase Distribution Board & Inverter Wiring",
    organizationName: "Brahmaputra Residential Projects (Demo)",
    tradeCategory: "Electrical",
    categorySlug: "electrical",
    requiredSkills: ["Home Wiring", "MCB Panel Setup", "Inverter Installation", "Earthing Safety"],
    description:
      "Need an experienced electrician for a 4-unit residential flat renovation in Beltola. Work includes MCB box replacement, earthing inspection, and inverter line separation.",
    locationCity: "Guwahati",
    locationDistrict: "Kamrup Metropolitan",
    locationState: "Assam",
    locationPincode: "781028",
    expectedDurationDays: 4,
    dailyWageMin: 950,
    dailyWageMax: 1350,
    paymentTerms: "Direct daily or completion transfer from requester (0% platform fee)",
    status: "open",
    postedAt: "2026-12-20T09:00:00Z",
    isDemoRecord: true,
    minimumAgeYears: 18,
    platformCommissionPercent: 0,
  },
  {
    id: "demo-opp-ghy-plumb-02",
    title: "Overhead Tank Pipeline & Bathroom Fixture Overhaul",
    organizationName: "Six Mile Homes Association (Demo)",
    tradeCategory: "Plumbing",
    categorySlug: "plumbing",
    requiredSkills: ["CPVC Pipe Fitting", "Leak Detection", "Bathroom Fittings", "Water Tank Plumbing"],
    description:
      "Replace corroded overhead tank outlet lines, install pressure relief valves, and fit new bathroom mixers across two residential floors.",
    locationCity: "Guwahati",
    locationDistrict: "Kamrup Metropolitan",
    locationState: "Assam",
    locationPincode: "781022",
    expectedDurationDays: 3,
    dailyWageMin: 850,
    dailyWageMax: 1200,
    paymentTerms: "Direct payment upon milestone sign-off (0% platform fee)",
    status: "open",
    postedAt: "2026-12-21T10:30:00Z",
    isDemoRecord: true,
    minimumAgeYears: 18,
    platformCommissionPercent: 0,
  },
  {
    id: "demo-opp-shl-carp-03",
    title: "Teak Door Frame Repair & Modular Kitchen Cabinet Fitting",
    organizationName: "Laitumkhrah Interior Works (Demo)",
    tradeCategory: "Carpentry & Furniture",
    categorySlug: "carpentry",
    requiredSkills: ["Door & Window Repair", "Modular Cabinet Assembly", "Wood Joinery"],
    description:
      "Experienced carpenter required for fitting hinged kitchen shutters, adjusting swollen wooden doors, and polishing entry frames.",
    locationCity: "Shillong",
    locationDistrict: "East Khasi Hills",
    locationState: "Meghalaya",
    locationPincode: "793003",
    expectedDurationDays: 5,
    dailyWageMin: 900,
    dailyWageMax: 1400,
    paymentTerms: "Direct weekly transfer by contractor (0% platform fee)",
    status: "open",
    postedAt: "2026-12-22T08:15:00Z",
    isDemoRecord: true,
    minimumAgeYears: 18,
    platformCommissionPercent: 0,
  },
  {
    id: "demo-opp-ghy-ac-04",
    title: "Split AC Deep Servicing & Gas Pressure Check (6 Units)",
    organizationName: "Dispur Diagnostic Clinic (Demo)",
    tradeCategory: "AC & Appliance Repair",
    categorySlug: "appliances",
    requiredSkills: ["Split AC Service", "Gas Refilling", "Drain Line Cleaning"],
    description:
      "Preventive servicing of six 1.5-ton split AC units at a clinic near Dispur Secretariat. Must carry manifold gauge and standard safety gear.",
    locationCity: "Dispur",
    locationDistrict: "Kamrup Metropolitan",
    locationState: "Assam",
    locationPincode: "781006",
    expectedDurationDays: 2,
    dailyWageMin: 1100,
    dailyWageMax: 1500,
    paymentTerms: "Same-day direct UPI or bank payout (0% platform fee)",
    status: "open",
    postedAt: "2026-12-22T14:00:00Z",
    isDemoRecord: true,
    minimumAgeYears: 18,
    platformCommissionPercent: 0,
  },
  {
    id: "demo-opp-shl-paint-05",
    title: "Exterior Weatherproof Painting & Dampness Waterproofing",
    organizationName: "Police Bazar Heritage Guest House (Demo)",
    tradeCategory: "Home Repair & Maintenance",
    categorySlug: "home-repair",
    requiredSkills: ["Waterproofing", "Wall Putty", "Exterior Painting", "Crack Filling"],
    description:
      "Treat monsoon dampness on two exterior walls, apply waterproof primer, and complete two coats of weather-shield paint. Materials supplied on site.",
    locationCity: "Shillong",
    locationDistrict: "East Khasi Hills",
    locationState: "Meghalaya",
    locationPincode: "793001",
    expectedDurationDays: 6,
    dailyWageMin: 800,
    dailyWageMax: 1150,
    paymentTerms: "Direct 3-day milestone payout (0% platform fee)",
    status: "open",
    postedAt: "2026-12-23T07:45:00Z",
    isDemoRecord: true,
    minimumAgeYears: 18,
    platformCommissionPercent: 0,
  },
  {
    id: "demo-opp-ghy-const-06",
    title: "Tile Grouting & Balcony Masonry Repair Crew",
    organizationName: "Kamrup Civil Maintenance (Demo)",
    tradeCategory: "Construction & Labour",
    categorySlug: "construction",
    requiredSkills: ["Tile Laying", "Masonry Repair", "Cement Plastering"],
    description:
      "Need 2 skilled masons/tile workers for balcony floor slope leveling, vitrified tile replacement, and waterproof grouting.",
    locationCity: "Guwahati",
    locationDistrict: "Kamrup Metropolitan",
    locationState: "Assam",
    locationPincode: "781005",
    expectedDurationDays: 4,
    dailyWageMin: 850,
    dailyWageMax: 1200,
    paymentTerms: "Direct bank/UPI transfer every 2 days (0% platform fee)",
    status: "open",
    postedAt: "2026-12-23T12:00:00Z",
    isDemoRecord: true,
    minimumAgeYears: 18,
    platformCommissionPercent: 0,
  },
];
