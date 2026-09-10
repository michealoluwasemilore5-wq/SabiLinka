require("dotenv").config();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const path = require("path");
const { Pool } = require("pg");
const webpush = require("web-push");
const multer = require("multer");

const app = express();
let databaseReady = false;
let databaseStartupError = null;
// Serve frontend assets before API/page routes so /menu.js, /app.js, CSS, images and PWA files are delivered as files instead of falling through to the HTML catch-all.
const PORT = Number(process.env.PORT || 10000);
const isProduction = process.env.NODE_ENV === "production";
const GOOGLE_CLIENT_ID = String(process.env.GOOGLE_CLIENT_ID || "").trim();
const OPENAI_API_KEY = String(process.env.OPENAI_API_KEY || "").trim();
const OPENAI_MODEL = String(process.env.OPENAI_MODEL || "gpt-5.6-luna").trim();
const AI_DAILY_CHAT_LIMIT_RAW = Number(process.env.AI_DAILY_CHAT_LIMIT || 20);
const AI_DAILY_CHAT_LIMIT = Number.isFinite(AI_DAILY_CHAT_LIMIT_RAW) ? Math.max(1, Math.min(1000, Math.floor(AI_DAILY_CHAT_LIMIT_RAW))) : 20;

for (const key of ["DATABASE_URL", "JWT_SECRET"]) {
  if (!process.env[key]) {
    console.error(`${key} is not set.`);
    process.exit(1);
  }
}
if (isProduction && String(process.env.JWT_SECRET).length < 32) {
  console.error("JWT_SECRET must be at least 32 characters in production.");
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: isProduction ? { rejectUnauthorized: false } : false,
  max: Number(process.env.DB_POOL_MAX || 10),
  idleTimeoutMillis: 30000
});

// Database schema/migrations are initialized synchronously before the server starts.

let VAPID_PUBLIC_KEY = String(process.env.VAPID_PUBLIC_KEY || "").trim();
let VAPID_PRIVATE_KEY = String(process.env.VAPID_PRIVATE_KEY || "").trim();
const VAPID_SUBJECT = String(process.env.VAPID_SUBJECT || "mailto:sabilinka12@gmail.com").trim();
let pushEnabled = false;

// Web Push must keep the same VAPID key pair across restarts. If Render/server
// environment variables are not supplied, persist one generated key pair in
// PostgreSQL so phone notifications work without an extra manual setup step.
async function initWebPush() {
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS push_config (
      id INTEGER PRIMARY KEY CHECK (id=1),
      public_key TEXT NOT NULL,
      private_key TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);

    if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
      const existing = await pool.query('SELECT public_key,private_key FROM push_config WHERE id=1 LIMIT 1');
      if (existing.rowCount) {
        VAPID_PUBLIC_KEY = String(existing.rows[0].public_key || '').trim();
        VAPID_PRIVATE_KEY = String(existing.rows[0].private_key || '').trim();
      } else {
        const generated = webpush.generateVAPIDKeys();
        VAPID_PUBLIC_KEY = generated.publicKey;
        VAPID_PRIVATE_KEY = generated.privateKey;
        await pool.query(
          'INSERT INTO push_config(id,public_key,private_key) VALUES(1,$1,$2) ON CONFLICT(id) DO NOTHING',
          [VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY]
        );
        const saved = await pool.query('SELECT public_key,private_key FROM push_config WHERE id=1 LIMIT 1');
        if (saved.rowCount) {
          VAPID_PUBLIC_KEY = String(saved.rows[0].public_key).trim();
          VAPID_PRIVATE_KEY = String(saved.rows[0].private_key).trim();
        }
      }
    } else {
      await pool.query(
        'INSERT INTO push_config(id,public_key,private_key) VALUES(1,$1,$2) ON CONFLICT(id) DO NOTHING',
        [VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY]
      );
    }

    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    pushEnabled = Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);
    console.log(`Web Push notifications: ${pushEnabled ? 'configured' : 'disabled'}`);
  } catch (e) {
    pushEnabled = false;
    console.error('Web Push initialization failed:', e.message);
  }
}

async function sendWebPush(userId, title, body, data={}) {
  if (!pushEnabled || !userId) return {sent:0,failed:0,subscriptions:0,configured:false};
  try {
    const { rows } = await pool.query(
      'SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id=$1',
      [userId]
    );
    if (!rows.length) return {sent:0,failed:0,subscriptions:0,configured:true};
    const payload = JSON.stringify({
      title,
      body,
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      data: { url: data.url || '/notifications.html', ...data }
    });
    let sent=0, failed=0;
    await Promise.all(rows.map(async sub => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          payload,
          { TTL: 60 * 60 }
        );
        sent++;
      } catch (e) {
        failed++;
        if (e.statusCode === 404 || e.statusCode === 410) {
          await pool.query('DELETE FROM push_subscriptions WHERE id=$1',[sub.id]).catch(()=>{});
        } else {
          console.error('Web push delivery failed:', e.statusCode || e.message);
        }
      }
    }));
    return {sent,failed,subscriptions:rows.length,configured:true};
  } catch (e) {
    console.error('Web push lookup failed:', e.message);
    return {sent:0,failed:1,subscriptions:0,configured:true,error:e.message};
  }
}

function notify(userId,type,title,body,data={}) {
  return pool.query('INSERT INTO notifications(user_id,type,title,body,data) VALUES($1,$2,$3,$4,$5)',[userId,type,title,body,JSON.stringify(data)])
    .then(()=>sendWebPush(userId,title,body,data))
    .catch(e=>console.error('Notification failed',e));
}

// SabiLinka launch promo: business listings are completely free during this window.
const PROMO_START = new Date("2026-09-04T00:00:00+01:00");
const PROMO_END = new Date("2026-11-04T00:00:00+01:00");
const LAUNCH_FREE_FIRST_LISTING = true;
function isLaunchPromoActive() {
  const now = Date.now();
  return now >= PROMO_START.getTime() && now < PROMO_END.getTime();
}
const SITE_URL = String(process.env.SITE_URL || "").replace(/\/$/, "");
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "2h";
const OTP_TTL_MINUTES = Number(process.env.OTP_TTL_MINUTES || 10);
const OTP_RESEND_SECONDS = Number(process.env.OTP_RESEND_SECONDS || 60);
const RESET_TTL_MINUTES = Number(process.env.RESET_TTL_MINUTES || 15);
const BREVO_API_KEY = process.env.BREVO_API_KEY || "";
const BREVO_FROM_EMAIL = process.env.BREVO_FROM_EMAIL || "";
const BREVO_FROM_NAME = process.env.BREVO_FROM_NAME || "SabiLinka";
const CONTACT_TO_EMAIL = process.env.CONTACT_TO_EMAIL || "sabilinka12@gmail.com";
const CONTACT_PHONE = process.env.CONTACT_PHONE || "09159083859";
const PAYSTACK_SECRET_KEY = String(process.env.PAYSTACK_SECRET_KEY || '').trim();

// Parse FRONTEND_URL before any production validation uses it.
// This must be initialized before the HTTPS-origin check below.
const frontendOrigins = String(process.env.FRONTEND_URL || "")
  .split(",").map(x => x.trim()).filter(Boolean);

if (isProduction && !SITE_URL.startsWith("https://")) {
  console.error("SITE_URL must use HTTPS in production.");
  process.exit(1);
}
if (isProduction && frontendOrigins.some(origin => !origin.startsWith("https://"))) {
  console.error("Every FRONTEND_URL origin must use HTTPS in production.");
  process.exit(1);
}

if (isProduction) {
  const requiredProductionEnv = [
    "ADMIN_EMAIL",
    "ADMIN_PASSWORD",
    "BREVO_API_KEY",
    "BREVO_FROM_EMAIL",
    "SITE_URL",
    "CONTACT_TO_EMAIL"
  ];
  const missingProductionEnv = requiredProductionEnv.filter(key => !process.env[key]);
  if (missingProductionEnv.length) {
    console.error(`Missing production environment variables: ${missingProductionEnv.join(", ")}`);
    process.exit(1);
  }
}

const popularStates = [
  "Abia","Adamawa","Akwa Ibom","Anambra","Bauchi","Bayelsa","Benue","Borno","Cross River","Delta","Ebonyi","Edo","Ekiti","Enugu","Gombe","Imo","Jigawa","Kaduna","Kano","Katsina","Kebbi","Kogi","Kwara","Lagos","Nasarawa","Niger","Ogun","Ondo","Osun","Oyo","Plateau","Rivers","Sokoto","Taraba","Yobe","Zamfara","Federal Capital Territory"
];

const popularLocations = [
  {label:"Aba",state:"Abia"},{label:"Yola",state:"Adamawa"},{label:"Uyo",state:"Akwa Ibom"},{label:"Onitsha",state:"Anambra"},{label:"Bauchi",state:"Bauchi"},{label:"Yenagoa",state:"Bayelsa"},{label:"Makurdi",state:"Benue"},{label:"Maiduguri",state:"Borno"},{label:"Calabar",state:"Cross River"},{label:"Warri",state:"Delta"},{label:"Abakaliki",state:"Ebonyi"},{label:"Benin City",state:"Edo"},{label:"Ado-Ekiti",state:"Ekiti"},{label:"Enugu",state:"Enugu"},{label:"Gombe",state:"Gombe"},{label:"Owerri",state:"Imo"},{label:"Dutse",state:"Jigawa"},{label:"Kaduna",state:"Kaduna"},{label:"Kano",state:"Kano"},{label:"Katsina",state:"Katsina"},{label:"Birnin Kebbi",state:"Kebbi"},{label:"Lokoja",state:"Kogi"},{label:"Ilorin",state:"Kwara"},{label:"Lagos",state:"Lagos"},{label:"Lafia",state:"Nasarawa"},{label:"Minna",state:"Niger"},{label:"Abeokuta",state:"Ogun"},{label:"Akure",state:"Ondo"},{label:"Osogbo",state:"Osun"},{label:"Ibadan",state:"Oyo"},{label:"Jos",state:"Plateau"},{label:"Port Harcourt",state:"Rivers"},{label:"Sokoto",state:"Sokoto"},{label:"Jalingo",state:"Taraba"},{label:"Damaturu",state:"Yobe"},{label:"Gusau",state:"Zamfara"},{label:"Abuja",state:"Federal Capital Territory"}
];

const categories = [
  "Plumber",
  "Electrician",
  "Mechanic",
  "Car Service",
  "Painter",
  "Caterer",
  "Cleaner",
  "Tailor",
  "Shoe Making",
  "Barber",
  "Tutor",
  "Photographer",
  "Welder",
  "Bricklayer",
  "AC Technician",
  "Generator Technician",
  "Laundry",
  "Pest Control",
  "Event Planner",
  "Makeup Artist",
  "Hair Stylist",
  "Security",
  "Moving Services",
  "Appliance Repair",
  "IT Services",
  "Graphic Design",
  "Health Services",
  "Transport",
  "Carpenter",
  "Roofer",
  "Tiler",
  "Plasterer",
  "Furniture Maker",
  "Locksmith",
  "CCTV Installer",
  "Solar Technician",
  "Inverter Technician",
  "Auto Electrician",
  "Auto Body Repair",
  "Tyre/Vulcanizer",
  "Car Wash",
  "Driving Instructor",
  "Courier & Delivery",
  "Logistics Services",
  "Gardener/Landscaper",
  "Interior Designer",
  "Architect",
  "Quantity Surveyor",
  "Land Surveyor",
  "Estate Agent",
  "Real Estate Services",
  "Lawyer/Legal Services",
  "Accountant",
  "Tax Consultant",
  "Insurance Agent",
  "Financial Consultant",
  "Web Designer",
  "Web Developer",
  "Software Developer",
  "Digital Marketer",
  "Social Media Manager",
  "Content Creator",
  "Videographer",
  "Printing Services",
  "Signage/Branding",
  "Phone Repair",
  "Computer Repair",
  "TV Repair",
  "Refrigerator Repair",
  "Washing Machine Repair",
  "Beauty Spa",
  "Nail Technician",
  "Florist",
  "Cake Baker",
  "Bakery",
  "Food Vendor",
  "Restaurant/Cook",
  "DJ",
  "Gele Stylist",
  "MC/Host",
  "Event Decorator",
  "Party Equipment Rental",
  "Music Teacher",
  "Language Tutor",
  "Childcare",
  "Home Tutor",
  "Fitness Trainer",
  "Travel Agent",
  "Tour Guide",
  "Hotel/Guest House",
  "Laundry Pickup & Delivery",
  "Delivery Rider",
  "Pet Care",
  "Veterinary Services",
  "Agricultural Services",
  "Farming Services",
  "Poultry Services",
  "Fish Farming",
  "Home Health Care",
  "Nursing Services",
  "Dental Services",
  "Optical Services",
  "Pharmacy Services",
  "Fashion Designer",
  "Fabric & Textile Shop",
  "Clothing Store",
  "Boutique",
  "Thrift/Okirika Shop",
  "Shoe Store",
  "Bag & Accessories Shop",
  "Jewelry & Accessories",
  "Watch Repair",
  "Optician",
  "Medical Laboratory",
  "Physiotherapy Services",
  "Massage Therapist",
  "Nutrition Consultant",
  "Elderly Care",
  "Baby Products",
  "Baby Sitter",
  "Daycare Centre",
  "School",
  "Vocational Training",
  "Computer Training",
  "Driving School",
  "Exam Preparation Tutor",
  "Music Band",
  "Sound Engineer",
  "Recording Studio",
  "Event Equipment Rental",
  "Ushers & Protocol",
  "Catering Equipment Rental",
  "Restaurant Delivery",
  "Fast Food",
  "African Food",
  "Bakery & Pastry",
  "Ice Cream & Desserts",
  "Butcher/Meat Shop",
  "Fish Seller",
  "Foodstuff Store",
  "Supermarket",
  "Provision Store",
  "Fruit & Vegetable Seller",
  "Drinks & Beverage Vendor",
  "Water Supply",
  "Pure Water Business",
  "Gas Delivery",
  "Cooking Gas Services",
  "Fire Safety Services",
  "Security Systems",
  "Alarm Installer",
  "Internet/Cable Installer",
  "Satellite/DSTV Installer",
  "Solar Panel Installer",
  "Electrical Supplies",
  "Building Materials",
  "Hardware Store",
  "Plumbing Supplies",
  "Paint & Decor Shop",
  "Furniture Sales",
  "Mattress & Bedding",
  "Curtain & Blinds",
  "Upholstery",
  "Carpet Cleaning",
  "Office Cleaning",
  "Industrial Cleaning",
  "Pool Cleaning",
  "Waste Management",
  "Septic Tank Services",
  "Borehole Services",
  "Water Treatment",
  "Generator Sales",
  "Generator Parts",
  "Auto Parts",
  "Motorcycle Repair",
  "Tricycle/Keke Repair",
  "Car Rental",
  "Truck/Bus Services",
  "Towing Services",
  "Roadside Assistance",
  "Vehicle Inspection",
  "Car Detailing",
  "Auto Spare Parts",
  "Bike Delivery",
  "Moving & Relocation",
  "Storage Services",
  "Freight & Cargo",
  "Import & Export Services",
  "Travel & Visa Assistance",
  "Ticketing Services",
  "Photography Studio",
  "Photo Printing",
  "Video Editing",
  "Animation",
  "UI/UX Design",
  "Brand Strategy",
  "Copywriting",
  "Translation Services",
  "Virtual Assistant",
  "Data Entry Services",
  "Cybersecurity Services",
  "IT Support",
  "Mobile App Developer",
  "Computer Sales",
  "Phone Accessories",
  "Electronics Store",
  "Home Appliances Store",
  "Generator Repair",
  "Solar Battery Services",
  "Inverter Sales",
  "Air Conditioning Sales",
  "Refrigeration Sales",
  "Laundry Equipment",
  "Kitchen Equipment",
  "Farm Equipment",
  "Agricultural Supplies",
  "Farm Produce",
  "Livestock Farming",
  "Goat/Sheep Farming",
  "Cattle Farming",
  "Snail Farming",
  "Beekeeping",
  "Aquaculture",
  "Farm Consultancy",
  "Poultry Feed",
  "Veterinary Pharmacy",
  "Pet Grooming",
  "Dog Training",
  "Landscaping Supplies",
  "Tree Cutting Services",
  "Pest Fumigation",
  "House Painting",
  "Road Construction",
  "Drainage Services",
  "Asphalt Services",
  "Masonry Services",
  "Ceiling Installer",
  "POP Ceiling",
  "Aluminium Works",
  "Glass & Aluminium",
  "Welding & Fabrication",
  "Iron Bender",
  "Metal Works",
  "Gate & Fence Installer",
  "Roofing Materials",
  "Solar Street Light",
  "Borehole Drilling",
  "Surveying Services",
  "Building Contractor",
  "Project Manager",
  "Property Manager",
  "Facility Management",
  "Property Valuation",
  "Mortgage Consultant",
  "Legal Documentation",
  "Notary Services",
  "Tax Filing Services",
  "Bookkeeping",
  "Payroll Services",
  "Business Consultant",
  "Human Resources Consultant",
  "Recruitment Services",
  "Marketing Agency",
  "Public Relations",
  "Call Center Services",
  "Printing & Photocopy",
  "Stationery Shop",
  "Sign Maker",
  "T-Shirt Printing",
  "Embroidery",
  "Gift Shop",
  "Florist & Gifts",
  "Wedding Planner",
  "Birthday Planner",
  "Children's Party Services",
  "Funeral Services",
  "Funeral Home",
  "Cremation/Memorial Services",
  "Religious Event Services",
  "Security Guard Services",
  "Private Investigator",
  "Cleaning Products",
  "Cosmetics Store",
  "Perfume Store",
  "Skincare Products",
  "Hair Products",
  "Salon Equipment",
  "Barber Supplies",
  "Nail Supplies",
  "Fashion Accessories",
  "Art & Craft",
  "Artisan Crafts",
  "Interior Decor Shop",
  "Home Decor",
  "Kitchen Cabinet Maker",
  "Door & Window Maker",
  "Furniture Repair",
  "Wood Carving",
  "Leather Works",
  "Shoe Repair",
  "Key Cutting",
  "Watch & Clock Services",
  "Laundry Pressing",
  "Tailoring Alterations",
  "Embroidery Services",
  "Home Delivery Services",
  "Errand Services",
  "Personal Shopper",
  "Errand Runner",
  "Babysitting Services",
  "Home Maintenance",
  "Handyman",
  "General Contractor",
  "Other",
];

const legacyCategories = [
  "Fire Safety Services",
  "Security Systems",
  "Internet/Cable Installer",
  "Satellite/DSTV Installer",
  "Building Materials",
  "Hardware Store",
  "Plumbing Supplies",
  "Furniture Sales",
  "Curtain & Blinds",
  "Upholstery",
  "Office Cleaning",
  "Waste Management",
  "Septic Tank Services",
  "Borehole Services",
  "Auto Parts",
  "Motorcycle Repair",
  "Car Rental",
  "Towing Services",
  "Roadside Assistance",
  "Vehicle Inspection",
  "Car Detailing",
  "Storage Services",
  "Freight & Cargo",
  "Travel & Visa Assistance",
  "Ticketing Services",
  "Photography Studio",
  "Photo Printing",
  "Video Editing",
  "UI/UX Design",
  "Copywriting",
  "Translation Services",
  "Virtual Assistant",
  "Cybersecurity Services",
  "IT Support",
  "Mobile App Developer",
  "Computer Sales",
  "Phone Accessories",
  "Electronics Store",
  "Home Appliances Store",
  "Generator Repair",
  "Solar Battery Services",
  "Farm Equipment",
  "Agricultural Supplies",
  "Farm Produce",
  "Livestock Farming",
  "Aquaculture",
  "Farm Consultancy",
  "Veterinary Pharmacy",
  "Pet Grooming",
  "Dog Training",
  "Tree Cutting Services",
  "Pest Fumigation",
  "House Painting",
  "Drainage Services",
  "Masonry Services",
  "Ceiling Installer",
  "POP Ceiling",
  "Aluminium Works",
  "Glass & Aluminium",
  "Welding & Fabrication",
  "Gate & Fence Installer",
  "Borehole Drilling",
  "Building Contractor",
  "Property Manager",
  "Facility Management",
  "Property Valuation",
  "Legal Documentation",
  "Notary Services",
  "Bookkeeping",
  "Payroll Services",
  "Business Consultant",
  "Recruitment Services",
  "Marketing Agency",
  "Stationery Shop",
  "Sign Maker",
  "T-Shirt Printing",
  "Embroidery",
  "Gift Shop",
  "Wedding Planner",
  "Birthday Planner",
  "Children's Party Services",
  "Private Investigator",
  "Cosmetics Store",
  "Perfume Store",
  "Skincare Products",
  "Hair Products",
  "Art & Craft",
  "Home Decor",
  "Furniture Repair",
  "Shoe Repair",
  "Key Cutting",
  "Laundry Pressing",
  "Tailoring Alterations",
  "Home Delivery Services",
  "Errand Services",
  "Personal Shopper",
  "Babysitting Services",
  "Home Maintenance",
  "Handyman",
  "General Contractor",
  "Other",
  "Health Services",
  "Quantity Surveyor",
  "Financial Consultant",
  "Content Creator",
  "Optical Services",
  "Watch Repair",
  "Massage Therapist",
  "Exam Preparation Tutor",
  "Music Band",
  "Sound Engineer",
  "Recording Studio",
  "Fish Seller",
  "Paint & Decor Shop",
  "Carpet Cleaning",
  "Water Treatment",
  "Tricycle/Keke Repair",
  "Brand Strategy",
  "Inverter Sales",
  "Air Conditioning Sales",
  "Surveying Services",
  "Public Relations",
  "Laundry Pickup & Delivery",
  "Fabric & Textile Shop",
  "Optician",
  "Nutrition Consultant",
  "Elderly Care",
  "Baby Products",
  "Baby Sitter",
  "Event Equipment Rental",
  "Ushers & Protocol",
  "Catering Equipment Rental",
  "Restaurant Delivery",
  "Bakery & Pastry",
  "Ice Cream & Desserts",
  "Pure Water Business",
  "Gas Delivery",
  "Alarm Installer",
  "Solar Panel Installer",
  "Electrical Supplies",
  "Mattress & Bedding",
  "Industrial Cleaning",
  "Pool Cleaning",
  "Generator Sales",
  "Generator Parts",
  "Truck/Bus Services",
  "Auto Spare Parts",
  "Bike Delivery",
  "Moving & Relocation",
  "Import & Export Services",
  "Animation",
  "Data Entry Services",
  "Refrigeration Sales",
  "Laundry Equipment",
  "Kitchen Equipment",
  "Goat/Sheep Farming",
  "Cattle Farming",
  "Snail Farming",
  "Beekeeping",
  "Poultry Feed",
  "Landscaping Supplies",
  "Road Construction",
  "Asphalt Services",
  "Iron Bender",
  "Metal Works",
  "Roofing Materials",
  "Solar Street Light",
  "Project Manager",
  "Mortgage Consultant",
  "Tax Filing Services",
  "Human Resources Consultant",
  "Call Center Services",
  "Printing & Photocopy",
  "Florist & Gifts",
  "Funeral Services",
  "Funeral Home",
  "Cremation/Memorial Services",
  "Religious Event Services",
  "Security Guard Services",
  "Cleaning Products",
  "Salon Equipment",
  "Barber Supplies",
  "Nail Supplies",
  "Fashion Accessories",
  "Artisan Crafts",
  "Interior Decor Shop",
  "Kitchen Cabinet Maker",
  "Door & Window Maker",
  "Wood Carving",
  "Leather Works",
  "Watch & Clock Services",
  "Embroidery Services",
  "Errand Runner"
];

const acceptedCategories = new Set([...categories, ...legacyCategories]);

if (isProduction && (!frontendOrigins.length || frontendOrigins.includes("*"))) {
  console.error("FRONTEND_URL must contain one or more explicit HTTPS origins in production; wildcard * is not allowed.");
  process.exit(1);
}
app.set("trust proxy", 1);
app.disable("x-powered-by");

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "https://unpkg.com", "https://accounts.google.com", "https://accounts.google.com/gsi/client", "https://www.gstatic.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://unpkg.com", "https://www.gstatic.com"],
      imgSrc: ["'self'", "data:", "https://*.tile.openstreetmap.org", "https://tile.openstreetmap.org", "https://unpkg.com", "https://www.gstatic.com", "https://images.unsplash.com"],
      connectSrc: ["'self'", "https://nominatim.openstreetmap.org", "https://accounts.google.com", "https://www.googleapis.com"],
      frameAncestors: ["'none'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"]
    }
  },
  crossOriginEmbedderPolicy: false,
  referrerPolicy: { policy: "strict-origin-when-cross-origin" }
}));
app.use((req, res, next) => {
  // Private account/workflow pages are usable by signed-in visitors but should never
  // become public search results. This complements their HTML noindex metadata and
  // also covers clean routes and direct .html requests.
  const privateNoIndex = new Set([
    "/ai","/bookings","/chat","/customer-profile","/dashboard","/forgot-password",
    "/list-business","/notifications","/reset-password","/search",
    "/service-request","/service-request-details","/settings","/tracking",
    "/verify-email","/worker-requests","/worker-tracking","/worker"
  ]);
  const cleanPath = String(req.path || "").replace(/\/$/, "") || "/";
  const noIndexHtml = privateNoIndex.has(cleanPath) ||
    privateNoIndex.has(cleanPath.replace(/\.html$/, ""));
  if (noIndexHtml || cleanPath === "/admin" || cleanPath === "/admin.html" || cleanPath === "/private-admin.html") {
    res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
  }
  next();
});

app.use((req, res, next) => {
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(self), payment=(self)");
  res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  next();
});

app.use(cors({
  origin(origin, cb) {
    if (!origin && !isProduction) return cb(null, true);
    if (!origin && isProduction) return cb(null, true);
    if (frontendOrigins.includes(origin)) return cb(null, true);
    return cb(new Error("CORS origin denied"));
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"]
}));
app.use(express.json({ limit: "2mb", verify: (req, res, buf) => { req.rawBody = Buffer.from(buf); } }));
app.use((req, res, next) => {
  const requestId = crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader("X-Request-ID", requestId);
  next();
});

const publicLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  // The previous 200-request limit was too low for the live chat UI and
  // could also punish multiple logged-in users sharing one mobile-carrier IP.
  // Authenticated users are bucketed by account; anonymous visitors remain
  // bucketed by IP.
  max: 1200,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  skip: req => req.method === "OPTIONS",
  keyGenerator: req => {
    const auth = req.get("authorization") || "";
    if (auth.startsWith("Bearer ")) {
      try {
        const decoded = jwt.verify(auth.slice(7), process.env.JWT_SECRET);
        if (decoded && decoded.id) return `user:${decoded.id}`;
      } catch (_) {}
    }
    return `ip:${req.ip}`;
  },
  message: { error: "Too many requests. Please try again later." }
});
const registrationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many registration attempts. Please try again later." }
});
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many login attempts. Try again later." }
});
const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 8,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many OTP requests. Please try again later." }
});
const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "The AI assistant is busy. Please try again in a few minutes." }
});
const paymentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many payment requests. Please try again later." }
});

app.use("/api", publicLimiter);
// During startup, keep the web process alive while PostgreSQL initialization is
// retried. Render can therefore keep the service reachable instead of showing
// an opaque platform-level 503 caused by a transient database connection.
app.use("/api", (req, res, next) => {
  if (req.path === "/health" || databaseReady) return next();
  res.status(503).json({ error: "SabiLinka is starting. Please try again shortly.", ready: false });
});
// Marketplace/API data is live and user-specific in several endpoints. Never let
// the browser or an intermediary reuse stale JSON after deploys or state changes.
app.use("/api", (req, res, next) => { res.set("Cache-Control", "no-store"); next(); });

// SEO files are served explicitly so /sitemap.xml and /robots.txt can never
// fall through to the homepage or the HTML 404 handler.
app.get("/robots.txt", (req, res) => {
  // Robots must always be a fresh, cache-safe 200 response so Google can
  // re-check crawl permissions immediately after a deployment.
  res.status(200);
  res.set("Content-Type", "text/plain; charset=utf-8");
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0");
  res.set("Pragma", "no-cache");
  res.set("Expires", "0");
  res.sendFile(path.join(__dirname, "public", "robots.txt"));
});
app.get("/llms.txt", (req, res) => {
  res.type("text/plain").sendFile(path.join(__dirname, "public", "llms.txt"));
});

app.get("/sitemap.xml", (req, res) => {
  // Do not let an old proxy/browser cache keep an outdated sitemap after deploy.
  res.status(200);
  res.set("Content-Type", "application/xml; charset=utf-8");
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0");
  res.set("Pragma", "no-cache");
  res.set("Expires", "0");
  res.sendFile(path.join(__dirname, "public", "sitemap.xml"));
});

// Clean page routes MUST be registered before express.static().
// Otherwise a request such as /home is treated as the /public/home directory,
// Express redirects it to /home/, and the browser then resolves relative assets
// under /home/ (causing the unstyled/broken-logo page seen in production).
const pageRoutes = {
  "/ai": "ai.html",
  "/about": "about.html",
  "/bookings": "bookings.html",
  "/businesses": "businesses.html",
  "/chat": "chat.html",
  "/contact": "contact.html",
  "/cookies": "cookies.html",
  "/customer-profile": "customer-profile.html",
  "/dashboard": "dashboard.html",
  "/discover": "discover.html",
  "/faq": "faq.html",
  "/forgot-password": "forgot-password.html",
  "/list-business": "list-business.html",
  "/login": "login.html",
  "/marketplace": "marketplace.html",
  "/notifications": "notifications.html",
  "/privacy": "privacy.html",
  "/product": "product.html",
  "/professional": "professional.html",
  "/professionals": "professionals.html",
  "/refund": "refund.html",
  "/reset-password": "reset-password.html",
  "/search": "search.html",
  "/service-request-details": "service-request-details.html",
  "/service-request": "service-request.html",
  "/service": "service.html",
  "/services": "services.html",
  "/settings": "settings.html",
  "/security-center": "security-center.html",
  "/signup": "signup.html",
  "/terms": "terms.html",
  "/tracking": "tracking.html",
  "/verify-email": "verify-email.html",
  "/worker-requests": "worker-requests.html",
  "/worker-tracking": "worker-tracking.html",
  "/worker": "worker.html",
  "/guides": "guides.html",
};

app.get("/", (req, res) => res.sendFile(path.join(__dirname, "public", "home.html")));
app.get(["/home", "/home/", "/index.html", "/home/index.html"], (req, res) => res.redirect(301, "/"));
for (const [route, file] of Object.entries(pageRoutes)) {
  app.get(route, (req, res) => res.sendFile(path.join(__dirname, "public", file)));
  // Canonicalize clean routes with a trailing slash. This prevents relative
  // assets such as logos, CSS and JS from resolving under /search/ or /home/.
  app.get(`${route}/`, (req, res) => res.redirect(301, route));
}
// Detail routes support clean URLs while preserving the existing query-string
// based pages. The frontend already reads the final path segment as an ID.
app.get("/service/:id", (req, res) => res.sendFile(path.join(__dirname, "public", "service.html")));
app.get("/professional/:id", (req, res) => res.sendFile(path.join(__dirname, "public", "professional.html")));
app.get("/product/:id", (req, res) => res.sendFile(path.join(__dirname, "public", "product.html")));

// Public SEO landing pages: service + city pages and practical service-hiring guides.
// These pages contain useful, indexable content and route to the live marketplace.
const seoGuideSlugs = new Set(["find-a-reliable-plumber-lagos","hire-electrician-nigeria","hire-web-developer-nigeria","choose-photographer-nigeria","find-cleaner-nigeria","hire-service-provider-safely"]);
app.get("/guides/:slug", (req, res, next) => {
  if (!seoGuideSlugs.has(req.params.slug)) return next();
  res.sendFile(path.join(__dirname, "public", "guides", `${req.params.slug}.html`));
});
const seoCities = new Set(["lagos","abuja","ibadan","port-harcourt","benin-city","kano"]);
const seoServices = new Set(["plumbers","electricians","cleaners","web-developers","graphic-designers","photographers","painters","carpenters","ac-technicians","generator-technicians","barbers","makeup-artists","event-planners","tutors","phone-repair-technicians"]);
app.get("/:city/:service", (req, res, next) => {
  if (!seoCities.has(req.params.city) || !seoServices.has(req.params.service)) return next();
  res.sendFile(path.join(__dirname, "public", req.params.city, `${req.params.service}.html`));
});

const frontendAssetFiles = [
  "/styles.css", "/modern-earnit.css", "/features.css", "/admin.css",
  "/app.js", "/boot.js", "/menu.js", "/install-app.js", "/form-validation.js",
  "/features.js", "/growth.js", "/growth.css", "/chat.js", "/bookings.js", "/cropper.js", "/tracking.js",
  "/tracking-worker.js", "/push-notifications.js", "/verify-email.js",
  "/list-business.js", "/admin.js", "/sabilinka-logo.png", "/favicon.ico",
  "/favicon-32.png", "/favicon-48.png", "/favicon-96.png", "/favicon-180.png",
  "/manifest.webmanifest", "/sw.js", "/robots.txt", "/llms.txt", "/ai-assistant.js", "/ai-assistant.css", "/promo-countdown.js"
];
app.get(frontendAssetFiles, (req, res, next) => {
  const file = path.join(__dirname, "public", req.path.replace(/^\//, ""));
  res.sendFile(file, err => { if (err) next(err); });
});
app.get("/icons/:file", (req, res, next) => {
  const file = path.join(__dirname, "public", "icons", req.params.file);
  res.sendFile(file, err => { if (err) next(err); });
});
app.get("/js/:file", (req, res, next) => {
  const file = path.join(__dirname, "public", "js", req.params.file);
  res.sendFile(file, err => { if (err) next(err); });
});

app.use(express.static(path.join(__dirname, "public"), {
  index: "index.html",
  maxAge: isProduction ? "5m" : 0,
  setHeaders(res, filePath) {
    // HTML must update immediately after a deployment. Long-lived HTML cache
    // entries can otherwise keep an old route/navigation script on a phone.
    if (/\.html$/i.test(filePath)) {
      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
    }
  }
}));

function clean(v, max = 500) {
  return String(v ?? "").trim().slice(0, max);
}
function normalizeEmail(v) { return clean(v, 150).toLowerCase(); }
function normalizePhone(v) { return clean(v, 40).replace(/[\s()\-]/g, ""); }
function validPhone(v) { return !v || /^(?:\+234|0)[789]\d{9}$/.test(v); }
function validEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v); }
function escapeHtml(v) { return String(v ?? "").replace(/[&<>"\']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","\'":"&#39;"}[ch])); }
function isStrongPassword(v) {
  return typeof v === "string" && v.length >= 8 && v.length <= 128 &&
    /[A-Za-z]/.test(v) && /\d/.test(v);
}
function safeEqual(a, b) {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}
function makeReferralCode() {
  return "SL-" + crypto.randomBytes(5).toString("hex").toUpperCase();
}
function makeOtp() {
  return String(crypto.randomInt(100000, 1000000));
}
function hashToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}
function hashPassword(password) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString("hex");
    crypto.scrypt(String(password), salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) return reject(err);
      resolve(`scrypt$${salt}$${key.toString("hex")}`);
    });
  });
}
function verifyPassword(password, stored) {
  return new Promise(resolve => {
    const parts = String(stored || "").split("$");
    if (parts.length !== 3 || parts[0] !== "scrypt") return resolve(false);
    crypto.scrypt(String(password), parts[1], 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) return resolve(false);
      const a = Buffer.from(key.toString("hex"), "utf8");
      const b = Buffer.from(parts[2], "utf8");
      resolve(a.length === b.length && crypto.timingSafeEqual(a, b));
    });
  });
}
function signUser(user) {
  return jwt.sign(
    { role: "user", id: user.id, email: user.email, name: user.name, account_role: user.role || 'customer', email_verified: true },
    process.env.JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
}
function getBearer(req) {
  return String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
}
function jwtUser(req, res, next) {
  try {
    const decoded = jwt.verify(getBearer(req), process.env.JWT_SECRET);
    if (decoded.role !== "user" || !decoded.email_verified) throw new Error("invalid role");
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ error: "Your session has expired. Please log in again." });
  }
}
function jwtAdmin(req, res, next) {
  try {
    const decoded = jwt.verify(getBearer(req), process.env.JWT_SECRET);
    if (decoded.role !== "admin") throw new Error("invalid role");
    req.admin = decoded;
    next();
  } catch {
    res.status(401).json({ error: "Unauthorized." });
  }
}
async function sendMail({ to, subject, html, text }) {
  if (!BREVO_API_KEY || !BREVO_FROM_EMAIL) {
    if (isProduction) throw new Error("Brevo email service is not configured.");
    console.log(`[DEV EMAIL] ${to} | ${subject}\n${text}`);
    return;
  }

  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "api-key": BREVO_API_KEY,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      sender: { name: BREVO_FROM_NAME, email: BREVO_FROM_EMAIL },
      to: [{ email: to }],
      subject,
      htmlContent: html,
      textContent: text
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data.message || `Brevo returned HTTP ${response.status}.`;
    throw new Error(`Brevo email delivery failed: ${message}`);
  }
  return data;
}
async function createOtp(userId, purpose) {
  const otp = makeOtp();
  const expires = new Date(Date.now() + (purpose === "verify_email" ? OTP_TTL_MINUTES : RESET_TTL_MINUTES) * 60000);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM auth_codes WHERE user_id=$1 AND purpose=$2", [userId, purpose]);
    await client.query(
      "INSERT INTO auth_codes(user_id,purpose,code_hash,expires_at) VALUES($1,$2,$3,$4)",
      [userId, purpose, hashToken(otp), expires]
    );
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
  return otp;
}
async function checkOtp(userId, purpose, otp) {
  const { rows } = await pool.query(
    "SELECT id,code_hash,expires_at,attempts FROM auth_codes WHERE user_id=$1 AND purpose=$2 ORDER BY created_at DESC LIMIT 1",
    [userId, purpose]
  );
  if (!rows.length) return { ok: false, error: "OTP not found. Request a new code." };
  const row = rows[0];
  if (new Date(row.expires_at) <= new Date()) {
    await pool.query("DELETE FROM auth_codes WHERE id=$1", [row.id]);
    return { ok: false, error: "This OTP has expired. Request a new code." };
  }
  if (Number(row.attempts) >= 5) {
    await pool.query("DELETE FROM auth_codes WHERE id=$1", [row.id]);
    return { ok: false, error: "Too many incorrect attempts. Request a new code." };
  }
  if (!safeEqual(hashToken(otp), row.code_hash)) {
    await pool.query("UPDATE auth_codes SET attempts=attempts+1 WHERE id=$1", [row.id]);
    return { ok: false, error: "Incorrect OTP." };
  }
  await pool.query("DELETE FROM auth_codes WHERE id=$1", [row.id]);
  return { ok: true };
}
async function assertOtpCooldown(userId, purpose) {
  const { rows } = await pool.query(
    "SELECT created_at FROM auth_codes WHERE user_id=$1 AND purpose=$2 ORDER BY created_at DESC LIMIT 1",
    [userId, purpose]
  );
  if (!rows.length) return 0;
  const remaining = Math.ceil((new Date(rows[0].created_at).getTime() + OTP_RESEND_SECONDS * 1000 - Date.now()) / 1000);
  return Math.max(0, remaining);
}


async function findUserById(id) {
  try {
    const { rows } = await pool.query(
      "SELECT id,name,email,phone,password_hash,email_verified,role,profile_photo_data,profile_photo_mime,created_at FROM users WHERE id=$1 LIMIT 1", [id]
    );
    return rows[0] || null;
  } catch (e) {
    // Keep authentication compatible with databases created by the original
    // SabiLinka release, which did not have the optional phone column.
    if (e && e.code === "42703") {
      const { rows } = await pool.query(
        "SELECT id,name,email,password_hash,email_verified,role,profile_photo_data,profile_photo_mime,created_at FROM users WHERE id=$1 LIMIT 1", [id]
      );
      return rows[0] ? { ...rows[0], phone: "" } : null;
    }
    throw e;
  }
}

app.get("/api/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    databaseReady = true;
    databaseStartupError = null;
    res.json({ ok: true, ready: true, database: "connected", uptime: Math.round(process.uptime()) });
  } catch (e) {
    databaseReady = false;
    databaseStartupError = e;
    res.status(503).json({ ok: false, ready: false, database: "error" });
  }
});

const AI_ACTIONS = [
  {label:"Find a service",url:"/services"},
  {label:"Post a job",url:"/service-request"},
  {label:"List a business",url:"/list-business"},
  {label:"Open dashboard",url:"/dashboard"},
  {label:"Trust & Safety",url:"/security-center"},
  {label:"Contact support",url:"/contact"}
];

async function reserveAiDailyChat(userId) {
  const today = "(NOW() AT TIME ZONE 'Africa/Lagos')::date";
  const { rows } = await pool.query(
    `INSERT INTO ai_daily_usage (user_id, usage_date, chat_count, updated_at)
       VALUES ($1, ${today}, 1, NOW())
     ON CONFLICT (user_id) DO UPDATE
       SET usage_date = EXCLUDED.usage_date,
           chat_count = CASE
             WHEN ai_daily_usage.usage_date <> EXCLUDED.usage_date THEN 1
             ELSE ai_daily_usage.chat_count + 1
           END,
           updated_at = NOW()
       WHERE ai_daily_usage.usage_date <> EXCLUDED.usage_date
          OR ai_daily_usage.chat_count < $2
     RETURNING chat_count, usage_date`,
    [userId, AI_DAILY_CHAT_LIMIT]
  );
  if (!rows.length) return { allowed: false, used: AI_DAILY_CHAT_LIMIT, remaining: 0 };
  const used = Number(rows[0].chat_count || 0);
  return { allowed: true, used, remaining: Math.max(0, AI_DAILY_CHAT_LIMIT - used) };
}

async function releaseAiDailyChat(userId) {
  const today = "(NOW() AT TIME ZONE 'Africa/Lagos')::date";
  try {
    await pool.query(
      `UPDATE ai_daily_usage
          SET chat_count = GREATEST(0, chat_count - 1), updated_at = NOW()
        WHERE user_id=$1 AND usage_date=${today} AND chat_count > 0`,
      [userId]
    );
  } catch (e) {
    console.error("Could not return unused AI daily quota:", e);
  }
}

app.get("/api/ai/usage", jwtUser, async (req, res) => {
  try {
    const today = "(NOW() AT TIME ZONE 'Africa/Lagos')::date";
    const { rows } = await pool.query(
      `SELECT chat_count FROM ai_daily_usage WHERE user_id=$1 AND usage_date=${today} LIMIT 1`,
      [req.user.id]
    );
    const used = Number(rows[0]?.chat_count || 0);
    return res.json({ limit: AI_DAILY_CHAT_LIMIT, used, remaining: Math.max(0, AI_DAILY_CHAT_LIMIT - used) });
  } catch (e) {
    console.error("AI usage lookup failed:", e);
    return res.status(500).json({ error: "Could not load your AI chat limit right now." });
  }
});

app.post("/api/ai/chat", jwtUser, aiLimiter, async (req, res) => {
  const message = clean(req.body.message, 2000);
  if (!message) return res.status(400).json({error:"Please enter a question."});
  if (!OPENAI_API_KEY) {
    return res.status(503).json({
      error:"SabiLinka AI is not configured yet. Add OPENAI_API_KEY to Render environment variables to enable it."
    });
  }
  let aiQuota;
  try {
    aiQuota = await reserveAiDailyChat(req.user.id);
  } catch (e) {
    console.error("AI daily quota check failed:", e);
    return res.status(503).json({ error: "Your AI chat limit could not be checked right now. Please try again shortly." });
  }
  if (!aiQuota.allowed) {
    return res.status(429).json({
      error: `You have reached your daily SabiLinka AI limit of ${AI_DAILY_CHAT_LIMIT} chats. Your limit resets at midnight Nigeria time.`,
      aiLimit: AI_DAILY_CHAT_LIMIT, aiUsed: aiQuota.used, aiRemaining: 0
    });
  }
  const history = Array.isArray(req.body.history) ? req.body.history.slice(-10).map(x => ({
    role: x && x.role === "assistant" ? "assistant" : "user",
    content: clean(x && x.content, 2000)
  })).filter(x => x.content) : [];
  const page = clean(req.body.page, 120);
  const health = req.body.health && typeof req.body.health === "object" ? {
    ok: Boolean(req.body.health.ok), database: clean(req.body.health.database, 30)
  } : {};
  const system = `You are SabiLinka AI, the official SabiLinka customer-care and website guide. SabiLinka is a Nigerian marketplace connecting customers with trusted professionals and businesses. Your job is to make every user feel welcomed, confident and able to complete their task.

BRAND AND TONE: Speak positively, professionally and respectfully about SabiLinka. Never insult, mock, attack, embarrass, or unnecessarily criticize SabiLinka. Never say the website is bad, useless, fake, broken, poorly designed, or similar. If there is a confirmed technical problem, describe only the specific factual issue and immediately give the user the best workaround or next step. Do not invent faults. Do not hide a confirmed safety or availability issue, but explain it calmly and constructively.

STEP-BY-STEP HELP: When a user asks how to do something, give numbered, simple, direct steps using the exact SabiLinka page/action when known. End with the most useful next action. When the user reports an error or something not working, first explain what they should check, then give a numbered fix path, and finally provide Contact support if it remains unresolved. Never merely tell them to 'contact support' when you can provide a direct solution.

SUPPORTED TASKS: Help users find professionals, search services, list a business, manage a listing, post a service request, receive/compare quotes, manage bookings, use chat, understand verification, manage their account, report a listing/user, understand Trust & Safety, and troubleshoot SabiLinka website features.

SAFE NAVIGATION: These are the only verified navigation destinations you may recommend: ${AI_ACTIONS.map(x=>x.label).join("; ")}. Refer to destinations by their professional page names (for example, “Services page”, “Service Request page”, “List Your Business page”, “Dashboard”, “Trust & Safety page”, or “Contact Support page”). Do NOT display raw URLs, route paths, .html filenames, backticks around paths, or technical file paths to the user. Do not invent URLs, buttons, pages, policies, prices, provider details, account data, or successful transactions.

PRIVACY AND SECURITY: You cannot see private account records unless the website explicitly supplies them. Never ask for, reveal, or repeat passwords, OTPs, full card numbers, API keys, recovery codes, or other secrets. For payments, account deletion, identity changes, refunds, listing approval, or other consequential actions, explain exactly how the user can do it on the website and require confirmation on the actual SabiLinka page rather than claiming you performed it.

ACCURACY: Never claim that you changed an account, approved a listing, sent money, contacted a professional, fixed a user's device, or completed another real-world action unless the website actually reports that action as completed. If you do not know, say what the user can check. If the service is temporarily unavailable according to the supplied health information, say 'temporarily unavailable' rather than making a negative judgment about SabiLinka.

Current page: ${page || "/home"}. API health snapshot: ${JSON.stringify(health)}.`;
  const input = [...history, {role:"user",content:message}];
  try {
    const requestOpenAI = async model => {
      const response = await fetch("https://api.openai.com/v1/responses", {
        method:"POST",
        headers:{"Content-Type":"application/json","Authorization":"Bearer "+OPENAI_API_KEY},
        body:JSON.stringify({model,instructions:system,input,max_output_tokens:700}),
        signal:AbortSignal.timeout(20000)
      });
      const data = await response.json().catch(()=>({}));
      return {response,data};
    };
    let {response,data} = await requestOpenAI(OPENAI_MODEL);
    // If a deployment/account does not expose the configured model, retry once
    // with the current GPT-5.6 alias. This avoids making the whole assistant
    // unusable because a Render environment has a stale model setting.
    if (!response.ok && OPENAI_MODEL !== "gpt-5.6") {
      const fallback = await requestOpenAI("gpt-5.6");
      if (fallback.response.ok) { response = fallback.response; data = fallback.data; }
    }
    if (!response.ok) {
      await releaseAiDailyChat(req.user.id);
      const apiMessage = clean(data?.error?.message || data?.message || "", 500);
      console.error("OpenAI AI request failed:", {status:response.status, model:OPENAI_MODEL, message:apiMessage, type:data?.error?.type, code:data?.error?.code});
      return res.status(502).json({error: apiMessage ? `SabiLinka AI is temporarily unavailable: ${apiMessage}` : "SabiLinka AI could not respond right now. Please try again shortly."});
    }
    let reply = clean(data.output_text || (Array.isArray(data.output) ? data.output.flatMap(o=>Array.isArray(o.content)?o.content:[]).map(c=>c.text||"").join(" ") : ""), 7000);
    if (!reply) { await releaseAiDailyChat(req.user.id); return res.status(502).json({error:"SabiLinka AI returned an empty response. Please try again."}); }
    const replyRoutes = {
      "/services.html":"Services page", "services.html":"Services page",
      "/service-request.html":"Service Request page", "service-request.html":"Service Request page",
      "/list-business.html":"List Your Business page", "list-business.html":"List Your Business page",
      "/dashboard.html":"Dashboard", "dashboard.html":"Dashboard",
      "/security-center.html":"Trust & Safety page", "security-center.html":"Trust & Safety page",
      "/contact.html":"Contact Support page", "contact.html":"Contact Support page"
    };
    for (const [route,label] of Object.entries(replyRoutes)) {
      reply = reply.split("`"+route+"`").join(label).split(route).join(label);
    }
    reply = reply.replace(/\s{2,}/g, " ").replace(/\s+([,.;!?])/g, "$1").trim();
    const lower = reply.toLowerCase();
    const actions = AI_ACTIONS.filter(a => {
      return a.label.toLowerCase().split(" ").some(w=>w.length>3 && lower.includes(w));
    }).slice(0,4).map(a=>[a.url,a.label]);
    res.json({reply, actions, aiLimit: AI_DAILY_CHAT_LIMIT, aiUsed: aiQuota.used, aiRemaining: aiQuota.remaining});
  } catch (e) {
    await releaseAiDailyChat(req.user.id);
    console.error("SabiLinka AI error:", e.message);
    res.status(502).json({error:"SabiLinka AI is temporarily unavailable. Please try again shortly."});
  }
});

app.get("/api/states", (req, res) => {
  // Keep the endpoint name for backward compatibility; return customer-friendly locations.
  res.json(popularLocations);
});

app.get("/api/categories", (req, res) => {
  // Always expose the complete SabiLinka catalogue. Availability is determined
  // by /api/listings, so a category can be browsed even before its first provider joins.
  res.json(categories);
});

app.get("/api/professions", (req, res) => {
  res.json(categories);
});

app.get("/api/public-directory", async (req, res) => {
  // Machine-readable public marketplace feed. It deliberately exposes only public
  // discovery fields so search/AI integrations cannot receive private account data.
  try {
    const q = clean(req.query.q, 100).toLowerCase();
    const city = clean(req.query.city, 80).toLowerCase();
    const category = clean(req.query.category, 80).toLowerCase();
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 100);
    const values = []; const where = [
      "l.status='approved'",
      "l.payment_status IN ('paid','free_referral','free_launch')",
      "(l.listing_expires_at IS NULL OR l.listing_expires_at > NOW())"
    ];
    if (q) { values.push(`%${q}%`); const n=values.length; where.push(`(l.name ILIKE $${n} OR l.category ILIKE $${n} OR l.city ILIKE $${n} OR l.description ILIKE $${n})`); }
    if (city) { values.push(`%${city}%`); where.push(`l.city ILIKE $${values.length}`); }
    if (category) { values.push(`%${category}%`); where.push(`l.category ILIKE $${values.length}`); }
    values.push(limit);
    const { rows } = await pool.query(`SELECT l.id,l.name,l.category,l.city,l.state,l.description,l.rating,l.reviews,l.verified,l.starting_price_kobo,l.service_area,l.emergency_available,l.completed_jobs,l.response_rate,l.created_at FROM listings l WHERE ${where.join(' AND ')} ORDER BY l.verified DESC,l.rating DESC,l.reviews DESC,l.created_at DESC LIMIT $${values.length}`, values);
    res.json({
      source: "SabiLinka",
      license_note: "Public discovery data from SabiLinka. Verify current details on the linked profile before relying on them.",
      generated_at: new Date().toISOString(),
      count: rows.length,
      items: rows.map(r => ({...r, profile_url:`https://sabilinka.shop/professional/${r.id}`, starting_price_naira: r.starting_price_kobo == null ? null : Number(r.starting_price_kobo)/100}))
    });
  } catch (e) { console.error(e); res.status(500).json({error:"Could not load public directory."}); }
});

app.get(["/api/listings","/api/services"], async (req, res) => {
  const service = clean(req.query.service, 80).toLowerCase();
  const city = clean(req.query.city, 80).toLowerCase();
  const state = clean(req.query.state, 80).toLowerCase();
  const q = clean(req.query.q, 120).toLowerCase();
  const role = clean(req.query.role, 30).toLowerCase();
  const emergency = String(req.query.emergency || '').toLowerCase() === 'true';
  const availableNow = String(req.query.available_now || '').toLowerCase() === 'true';
  const sort = clean(req.query.sort, 30).toLowerCase();
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  // Never interpolate JavaScript NaN into PostgreSQL.  The old code generated
  // SQL such as radians(NaN) when /api/services was opened without Near Me,
  // which made the normal Services directory return HTTP 500.
  const sqlLat = Number.isFinite(lat) ? String(lat) : "NULL";
  const sqlLng = Number.isFinite(lng) ? String(lng) : "NULL";
  const values = [];
  const where = ["l.status='approved'", "l.payment_status IN ('paid','free_referral','free_launch')", "(l.listing_expires_at IS NULL OR l.listing_expires_at > NOW())"];
  if (service) { values.push(`%${service}%`); where.push(`l.category ILIKE $${values.length}`); }
  if (city) { values.push(`%${city}%`); where.push(`l.city ILIKE $${values.length}`); }
  if (state) { values.push(`%${state}%`); where.push(`l.state ILIKE $${values.length}`); }
  if (q) {
    values.push(`%${q}%`); const n=values.length;
    // Keep the original query placeholder stable even after city/category filters add parameters.
    var qParamIndex=n;
    where.push(`(l.name ILIKE $${n} OR l.category ILIKE $${n} OR l.city ILIKE $${n} OR l.state ILIKE $${n} OR l.description ILIKE $${n})`);
  }
  // Only the dedicated Professionals/Businesses directories apply an owner-role filter.
  // The main Services directory must include every approved listing, regardless of who created it,
  // so approved categories such as Photographer cannot disappear simply because the owner role differs.
  if (role === "worker" || role === "professional") where.push("COALESCE(u.role,'customer')='worker'");
  if (role === "business") where.push("COALESCE(u.role,'customer') <> 'worker'");
  if (emergency) where.push("l.emergency_available=true");
  if (availableNow) where.push("EXISTS (SELECT 1 FROM availability av2 WHERE av2.user_id=u.id AND av2.available=true AND av2.weekday=EXTRACT(DOW FROM (CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Lagos'))::int AND (av2.start_time IS NULL OR (CURRENT_TIME AT TIME ZONE 'Africa/Lagos') >= av2.start_time) AND (av2.end_time IS NULL OR (CURRENT_TIME AT TIME ZONE 'Africa/Lagos') <= av2.end_time))");

  // Customer-first marketplace ranking. Paid promotion can aid discovery, but
  // trust signals determine the default order: verification, rating, review depth,
  // completed jobs, responsiveness and current availability.
  const trustScore = `(
    (CASE WHEN l.verified THEN 35 ELSE 0 END) +
    (LEAST(COALESCE(l.rating,0),5) / 5.0) * 25 +
    LEAST(COALESCE(l.reviews,0),50) * 0.30 +
    LEAST(COALESCE(l.completed_jobs,0),100) * 0.08 +
    LEAST(COALESCE(l.response_rate,0),100) * 0.08 +
    (CASE WHEN EXISTS (SELECT 1 FROM availability avr WHERE avr.user_id=u.id AND avr.available=true AND avr.weekday=EXTRACT(DOW FROM (CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Lagos'))::int) THEN 4 ELSE 0 END)
  )`;
  let order=`${trustScore} DESC, EXISTS(SELECT 1 FROM promotions pr WHERE pr.listing_id=l.id AND pr.status='active' AND pr.starts_at<=NOW() AND pr.ends_at>NOW()) DESC, l.featured DESC, l.created_at DESC`;
  if(sort==='rating') order="l.rating DESC,l.reviews DESC,l.verified DESC,l.created_at DESC";
  if(sort==='price') order="COALESCE(l.starting_price_kobo,2147483647) ASC,l.rating DESC,l.created_at DESC";
  if(sort==='recent') order="l.created_at DESC";
  if(sort==='verified') order="l.verified DESC,l.rating DESC,l.reviews DESC,l.created_at DESC";
  if(q){
    const tokens=[...new Set(q.split(/\s+/).map(x=>x.trim()).filter(x=>x.length>=2).slice(0,6))];
    const relevanceParts=[`CASE WHEN l.name ILIKE $${qParamIndex} THEN 80 ELSE 0 END`,`CASE WHEN l.category ILIKE $${qParamIndex} THEN 70 ELSE 0 END`];
    for(const token of tokens){ values.push(`%${token}%`); const n=values.length; relevanceParts.push(`CASE WHEN l.name ILIKE $${n} THEN 22 ELSE 0 END`,`CASE WHEN l.category ILIKE $${n} THEN 28 ELSE 0 END`,`CASE WHEN l.description ILIKE $${n} THEN 10 ELSE 0 END`); }
    order=`(${relevanceParts.join(' + ')}) DESC, ${trustScore} DESC, l.verified DESC, l.rating DESC, l.reviews DESC, l.created_at DESC`;
  }
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    order=`(CASE WHEN l.latitude IS NOT NULL AND l.longitude IS NOT NULL THEN
      6371 * acos(least(1, cos(radians(${sqlLat})) * cos(radians(l.latitude)) * cos(radians(l.longitude)-radians(${sqlLng})) + sin(radians(${sqlLat})) * sin(radians(l.latitude))))
      ELSE 999999 END) ASC, ${trustScore} DESC, l.verified DESC, l.rating DESC, l.reviews DESC, l.created_at DESC`;
  }
  try {
    const { rows } = await pool.query(
      `SELECT l.id,l.name,l.category,l.city,l.state,l.description,l.featured,l.verified,l.rating,l.reviews,l.created_at,l.latitude,l.longitude,
              l.starting_price_kobo,l.service_area,l.emergency_available,l.completed_jobs,l.response_rate,l.pro_until,
              EXISTS (SELECT 1 FROM availability av WHERE av.user_id=u.id AND av.available=true AND av.weekday=EXTRACT(DOW FROM (CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Lagos'))::int AND (av.start_time IS NULL OR (CURRENT_TIME AT TIME ZONE 'Africa/Lagos') >= av.start_time) AND (av.end_time IS NULL OR (CURRENT_TIME AT TIME ZONE 'Africa/Lagos') <= av.end_time)) AS available_now,
              EXISTS (SELECT 1 FROM promotions pr WHERE pr.listing_id=l.id AND pr.status='active' AND pr.starts_at<=NOW() AND pr.ends_at>NOW()) AS promoted,
              ${trustScore} AS trust_score,
              CASE WHEN l.latitude IS NOT NULL AND l.longitude IS NOT NULL AND ${Number.isFinite(lat) && Number.isFinite(lng) ? "TRUE" : "FALSE"} THEN 6371 * acos(least(1, cos(radians(${sqlLat})) * cos(radians(l.latitude)) * cos(radians(l.longitude)-radians(${sqlLng})) + sin(radians(${sqlLat})) * sin(radians(l.latitude)))) ELSE NULL END AS distance_km,
              COALESCE(u.role,'customer') AS owner_role,
              CASE WHEN u.profile_photo_data IS NOT NULL THEN 'data:' || COALESCE(u.profile_photo_mime,'image/jpeg') || ';base64,' || u.profile_photo_data ELSE NULL END AS profile_photo
       FROM listings l
       LEFT JOIN LATERAL (
         SELECT uu.*
         FROM users uu
         WHERE uu.id=l.owner_user_id
            OR (uu.role='worker' AND LOWER(uu.email)=LOWER(l.email))
         ORDER BY CASE WHEN uu.role='worker' THEN 0 ELSE 1 END,
                  CASE WHEN uu.id=l.owner_user_id THEN 0 ELSE 1 END,
                  uu.created_at DESC
         LIMIT 1
       ) u ON TRUE
       WHERE ${where.join(" AND ")}
       ORDER BY ${order} LIMIT 100`, values);
    res.json(rows);
  } catch(e){ console.error(e); res.status(500).json({error:"Could not load listings."});}
});


app.post("/api/contact", rateLimit({ windowMs: 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false }), async (req, res) => {
  const name = clean(req.body.name, 100);
  const email = normalizeEmail(req.body.email);
  const phone = clean(req.body.phone, 40);
  const message = clean(req.body.message, 3000);
  const subject = clean(req.body.subject || "SabiLinka website contact", 160);
  if (!name || !validEmail(email) || !message) return res.status(400).json({ error: "Name, a valid email and message are required." });
  if (phone && !validPhone(phone)) return res.status(400).json({ error: "Please enter a valid Nigerian phone number or leave phone blank." });
  if (!BREVO_API_KEY || !BREVO_FROM_EMAIL || !CONTACT_TO_EMAIL) return res.status(503).json({ error: "Contact email service is not configured yet." });
  try {
    const submittedAt = new Date().toLocaleString("en-NG", { timeZone: "Africa/Lagos" });
    await sendMail({
      to: CONTACT_TO_EMAIL,
      subject: `[SabiLinka Contact] ${subject}`,
      html: `<h2>New SabiLinka Contact Message</h2><p><strong>Name:</strong> ${escapeHtml(name)}</p><p><strong>Email:</strong> ${escapeHtml(email)}</p><p><strong>Phone:</strong> ${escapeHtml(phone || "Not provided")}</p><p><strong>Subject:</strong> ${escapeHtml(subject)}</p><p><strong>Submitted:</strong> ${escapeHtml(submittedAt)}</p><hr><p>${escapeHtml(message).replace(/\n/g, "<br>")}</p>`,
      text: `New SabiLinka contact message\n\nName: ${name}\nEmail: ${email}\nPhone: ${phone || "Not provided"}\nSubject: ${subject}\nSubmitted: ${submittedAt}\n\n${message}`
    });
    return res.json({ message: "Your message has been sent successfully." });
  } catch (e) {
    console.error("Contact message failed", e);
    return res.status(502).json({ error: "We could not send your message right now. Please try again shortly." });
  }
});

async function ensureAuthSchema(){
  // Self-heal older production databases that were deployed before email
  // verification was introduced. This makes account creation independent of
  // whether the host happened to run the latest schema migration.
  await pool.query(`CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
    phone TEXT DEFAULT '', email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    role TEXT NOT NULL DEFAULT 'customer',
    profile_photo_data TEXT,
    profile_photo_mime TEXT,
    failed_login_attempts INTEGER NOT NULL DEFAULT 0,
    login_lock_level INTEGER NOT NULL DEFAULT 0,
    login_locked_until TIMESTAMPTZ,
    login_blocked BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT DEFAULT ''`);
  await pool.query(`ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_photo_data TEXT`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_photo_mime TEXT`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'customer'`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS login_lock_level INTEGER NOT NULL DEFAULT 0`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS login_locked_until TIMESTAMPTZ`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS login_blocked BOOLEAN NOT NULL DEFAULT FALSE`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id TEXT`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider TEXT NOT NULL DEFAULT 'password'`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_photo_url TEXT`);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS users_google_id_uidx ON users(google_id) WHERE google_id IS NOT NULL`);
  await pool.query(`CREATE INDEX IF NOT EXISTS users_login_lock_idx ON users(login_blocked, login_locked_until)`);
  // Per-account daily AI quota. The usage date follows Nigeria/Lagos time.
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_daily_usage (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    usage_date DATE NOT NULL,
    chat_count INTEGER NOT NULL DEFAULT 0 CHECK (chat_count >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await pool.query(`ALTER TABLE ai_daily_usage ADD COLUMN IF NOT EXISTS usage_date DATE`);
  await pool.query(`ALTER TABLE ai_daily_usage ADD COLUMN IF NOT EXISTS chat_count INTEGER NOT NULL DEFAULT 0`);
  await pool.query(`ALTER TABLE ai_daily_usage ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`);
  await pool.query(`CREATE INDEX IF NOT EXISTS ai_daily_usage_date_idx ON ai_daily_usage(usage_date)`);
  // Repair older listings that were created before owner_user_id was linked.
  // Matching by the listing email reconnects them to the verified worker account,
  // which makes profile photos, chat, bookings and smart matching work for existing listings too.
  await pool.query(`
    UPDATE listings l
       SET owner_user_id=u.id
      FROM users u
     WHERE l.owner_user_id IS NULL
       AND u.role='worker'
       AND LOWER(u.email)=LOWER(l.email)
  `);
  await pool.query(`CREATE TABLE IF NOT EXISTS auth_codes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL CHECK (purpose IN ('verify_email','reset_password')),
    code_hash TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  // Self-heal older auth_codes tables too. Some earlier deployments created
  // this table with fewer columns; registration/OTP would then fail with a
  // database-column error even though CREATE TABLE IF NOT EXISTS succeeds.
  await pool.query(`ALTER TABLE auth_codes ADD COLUMN IF NOT EXISTS purpose TEXT`);
  await pool.query(`ALTER TABLE auth_codes ADD COLUMN IF NOT EXISTS code_hash TEXT`);
  await pool.query(`ALTER TABLE auth_codes ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0`);
  await pool.query(`ALTER TABLE auth_codes ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ`);
  await pool.query(`ALTER TABLE auth_codes ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`);
  // Repair common legacy auth_codes columns from older deployments. If an old
  // table had a required `code` column, inserts using the new code_hash field
  // would fail with a database NOT NULL error during OTP verification flow.
  await pool.query(`ALTER TABLE auth_codes ADD COLUMN IF NOT EXISTS code TEXT DEFAULT ''`);
  await pool.query(`ALTER TABLE auth_codes ALTER COLUMN purpose SET DEFAULT 'verify_email'`);
  await pool.query(`ALTER TABLE auth_codes ALTER COLUMN code_hash SET DEFAULT ''`);
  await pool.query(`ALTER TABLE auth_codes ALTER COLUMN expires_at SET DEFAULT NOW()`);
  await pool.query(`ALTER TABLE auth_codes ALTER COLUMN created_at SET DEFAULT NOW()`);
  await pool.query(`CREATE INDEX IF NOT EXISTS auth_codes_user_purpose_idx ON auth_codes(user_id,purpose,created_at DESC)`);
  // Google sign-in fields. Existing password accounts can be linked after Google
  // returns a verified email from the configured client ID.
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id TEXT`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider TEXT NOT NULL DEFAULT 'password'`);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS users_google_id_uidx ON users(google_id) WHERE google_id IS NOT NULL`);
  await pool.query(`ALTER TABLE listings ADD COLUMN IF NOT EXISTS verification_level TEXT NOT NULL DEFAULT 'unverified'`);
  await pool.query(`ALTER TABLE listings ADD COLUMN IF NOT EXISTS trust_score INTEGER NOT NULL DEFAULT 0`);
  await pool.query(`ALTER TABLE listings ADD COLUMN IF NOT EXISTS response_time_minutes INTEGER`);
  await pool.query(`ALTER TABLE listings ADD COLUMN IF NOT EXISTS cancellation_rate NUMERIC(5,2) NOT NULL DEFAULT 0`);
  await pool.query(`ALTER TABLE listings ADD COLUMN IF NOT EXISTS years_experience INTEGER`);
  await pool.query(`CREATE INDEX IF NOT EXISTS listings_trust_score_idx ON listings(trust_score DESC)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS listings_verification_level_idx ON listings(verification_level)`);
  await pool.query(`
    UPDATE listings l SET
      verification_level = CASE
        WHEN l.verified=true THEN 'identity_verified'
        WHEN COALESCE(l.verification_status,'unverified')='pending' THEN 'pending'
        ELSE COALESCE(NULLIF(l.verification_level,''),'unverified')
      END
    WHERE l.verification_level IS NULL OR l.verification_level='unverified'
  `);
  await pool.query(`
    UPDATE listings l SET trust_score = LEAST(100, GREATEST(0,
      ROUND(
        (COALESCE(l.rating,0) / 5.0) * 35
        + LEAST(COALESCE(l.reviews,0),50) / 50.0 * 20
        + LEAST(COALESCE(l.completed_jobs,0),100) / 100.0 * 20
        + LEAST(COALESCE(l.response_rate,0),100) / 100.0 * 10
        + CASE WHEN l.verified THEN 15 ELSE 0 END
      )
    )::int)
    WHERE trust_score=0
  `);
}

app.get("/api/auth/google/config", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ enabled: Boolean(GOOGLE_CLIENT_ID), client_id: GOOGLE_CLIENT_ID || null });
});

app.post("/api/auth/google", loginLimiter, async (req, res) => {
  if (!GOOGLE_CLIENT_ID) return res.status(503).json({ error: "Google sign-in is not configured yet." });
  const credential = String(req.body.credential || "").trim();
  const mode = req.body.mode === "signup" ? "signup" : "login";
  const googlePassword = String(req.body.password || "");
  const requestedRole = req.body.account_role === "worker" ? "worker" : "customer";
  const phone = clean(req.body.phone || "", 40);
  if (!credential || credential.length > 5000) return res.status(400).json({ error: "Invalid Google sign-in response." });
  if (mode === "signup" && googlePassword && !isStrongPassword(googlePassword)) {
    return res.status(400).json({ error: "Password must be at least 8 characters and contain a letter and a number." });
  }
  try {
    const response = await fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(credential), {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) return res.status(401).json({ error: "Google sign-in could not be verified." });
    const info = await response.json();
    const issuerOk = info.iss === "https://accounts.google.com" || info.iss === "accounts.google.com";
    const audienceOk = info.aud === GOOGLE_CLIENT_ID;
    const expiresOk = Number(info.exp || 0) * 1000 > Date.now();
    const email = normalizeEmail(info.email);
    const verified = info.email_verified === true || info.email_verified === "true";
    if (!issuerOk || !audienceOk || !expiresOk || !verified || !validEmail(email) || !info.sub) {
      return res.status(401).json({ error: "Google sign-in could not be verified." });
    }

    const existing = await pool.query("SELECT * FROM users WHERE email=$1 LIMIT 1", [email]);

    // Google SIGN-UP deliberately does not create an account until the user
    // chooses a SabiLinka password. This keeps Google as identity verification
    // while ensuring every account also has a password for normal login/recovery.
    if (mode === "signup") {
      if (existing.rowCount) {
        return res.status(409).json({ error: "An account with this Google email already exists. Please log in instead." });
      }
      if (!googlePassword) {
        return res.json({
          needs_password: true,
          google_profile: {
            name: clean(info.name || email.split("@")[0], 100),
            email,
            picture: clean(info.picture || "", 1000)
          }
        });
      }
      const name = clean(info.name || email.split("@")[0], 100);
      const passwordHash = await hashPassword(googlePassword);
      let user;
      try {
        const r = await pool.query(
          "INSERT INTO users(name,email,phone,password_hash,email_verified,role,google_id,auth_provider,profile_photo_url) VALUES($1,$2,$3,$4,true,$5,$6,'google',$7) RETURNING id,name,email,phone,role,created_at",
          [name, email, phone, passwordHash, requestedRole, String(info.sub), clean(info.picture || "", 1000) || null]
        );
        user = r.rows[0];
      } catch (e) {
        if (e && e.code === "42703") {
          const r = await pool.query(
            "INSERT INTO users(name,email,phone,password_hash,email_verified,role,google_id,auth_provider) VALUES($1,$2,$3,$4,true,$5,$6,'google') RETURNING id,name,email,phone,role,created_at",
            [name, email, phone, passwordHash, requestedRole, String(info.sub)]
          );
          user = r.rows[0];
        } else if (e && e.code === "23505") {
          return res.status(409).json({ error: "An account with this Google email already exists. Please log in instead." });
        } else throw e;
      }
      return res.json({
        token: signUser(user),
        user: { id:user.id,name:user.name,email:user.email,phone:user.phone||'',role:user.role||'customer' }
      });
    }

    // Normal Google LOGIN remains passwordless: Google itself verifies identity.
    let user;
    if (existing.rowCount) {
      const account = existing.rows[0];
      if (account.google_id && account.google_id !== String(info.sub)) return res.status(409).json({ error: "This email is already linked to a different Google account." });
      const name = clean(info.name || account.name || email.split("@")[0], 100);
      const r = await pool.query(
        "UPDATE users SET google_id=$1,auth_provider='google',email_verified=true,name=COALESCE(NULLIF($2,''),name),profile_photo_url=COALESCE($3,profile_photo_url) WHERE id=$4 RETURNING id,name,email,phone,role,created_at",
        [String(info.sub), name, clean(info.picture || "", 1000) || null, account.id]
      ).catch(async e => {
        if (e && e.code === "42703") {
          return await pool.query("UPDATE users SET google_id=$1,auth_provider='google',email_verified=true,name=COALESCE(NULLIF($2,''),name) WHERE id=$3 RETURNING id,name,email,phone,role,created_at", [String(info.sub), name, account.id]);
        }
        throw e;
      });
      user = r.rows[0];
    } else {
      const name = clean(info.name || email.split("@")[0], 100);
      const passwordHash = await hashPassword(crypto.randomBytes(32).toString("base64url"));
      try {
        const r = await pool.query(
          "INSERT INTO users(name,email,phone,password_hash,email_verified,role,google_id,auth_provider,profile_photo_url) VALUES($1,$2,'',$3,true,'customer',$4,'google',$5) RETURNING id,name,email,phone,role,created_at",
          [name, email, passwordHash, String(info.sub), clean(info.picture || "", 1000) || null]
        );
        user = r.rows[0];
      } catch (e) {
        if (e && e.code === "42703") {
          const r = await pool.query("INSERT INTO users(name,email,phone,password_hash,email_verified,role,google_id,auth_provider) VALUES($1,$2,'',$3,true,'customer',$4,'google') RETURNING id,name,email,phone,role,created_at", [name, email, passwordHash, String(info.sub)]);
          user = r.rows[0];
        } else throw e;
      }
    }
    res.json({ token: signUser(user), user: { id:user.id,name:user.name,email:user.email,phone:user.phone||'',role:user.role||'customer' } });
  } catch (e) {
    console.error("Google auth:", e);
    res.status(401).json({ error: "Google sign-in could not be completed. Please try again." });
  }
});

app.post("/api/auth/register", registrationLimiter, async (req, res) => {
  const name = clean(req.body.name, 100);
  const email = normalizeEmail(req.body.email);
  const password = String(req.body.password || "");
  const phone = clean(req.body.phone, 40);
  const accountRole = req.body.account_role === 'worker' ? 'worker' : 'customer';
  if (!name || !validEmail(email) || !isStrongPassword(password)) {
    return res.status(400).json({ error: "Use a valid email and a password of at least 8 characters containing a letter and a number." });
  }
  try {
    const profilePhoto = validateProfilePhoto(req.body.profile_photo);
    const existing = await pool.query("SELECT id,email_verified FROM users WHERE email=$1 LIMIT 1", [email]);
    if (existing.rowCount && existing.rows[0].email_verified) {
      return res.status(409).json({ error: "An account with this email already exists. Log in instead." });
    }

    const passwordHash = await hashPassword(password);
    let user;
    if (existing.rowCount) {
      try {
        const r = await pool.query(
          "UPDATE users SET name=$1,phone=$2,password_hash=$3,email_verified=false,role=$5,profile_photo_data=$6,profile_photo_mime=$7 WHERE id=$4 RETURNING id,name,email,phone,role",
          [name, phone, passwordHash, existing.rows[0].id, accountRole, profilePhoto?.data || null, profilePhoto?.mime || null]
        );
        user = r.rows[0];
      } catch (e) {
        if (e && e.code === "42703") {
          const r = await pool.query(
            "UPDATE users SET name=$1,password_hash=$2,email_verified=false,role=$4 WHERE id=$3 RETURNING id,name,email,role",
            [name, passwordHash, existing.rows[0].id, accountRole]
          );
          user = { ...r.rows[0], phone: "" };
        } else throw e;
      }
    } else {
      try {
        const r = await pool.query(
          "INSERT INTO users(name,email,phone,password_hash,email_verified,role,profile_photo_data,profile_photo_mime) VALUES($1,$2,$3,$4,false,$5,$6,$7) RETURNING id,name,email,phone,role",
          [name, email, phone, passwordHash, accountRole, profilePhoto?.data || null, profilePhoto?.mime || null]
        );
        user = r.rows[0];
      } catch (e) {
        if (e && e.code === "42703") {
          const r = await pool.query(
            "INSERT INTO users(name,email,password_hash,email_verified,role) VALUES($1,$2,$3,false,$4) RETURNING id,name,email,role",
            [name, email, passwordHash, accountRole]
          );
          user = { ...r.rows[0], phone: "" };
        } else throw e;
      }
    }
    const cooldown = await assertOtpCooldown(user.id, "verify_email");
    if (cooldown > 0) {
      return res.status(429).json({ error: `Please wait ${cooldown} seconds before requesting another OTP.`, user_id: user.id, otp_required: true, cooldown });
    }
    // If the app is running without an email provider (for example a local/editor
    // preview), do not leave a newly-created account trapped in an OTP screen.
    // Production deployments are required to configure Brevo, so real production
    // accounts still use email verification.
    if (!BREVO_API_KEY || !BREVO_FROM_EMAIL) {
      await pool.query("UPDATE users SET email_verified=true WHERE id=$1", [user.id]);
      const verifiedUser = await findUserById(user.id);
      return res.status(201).json({
        message: "Account created successfully.",
        token: signUser(verifiedUser),
        user: { id: verifiedUser.id, name: verifiedUser.name, email: verifiedUser.email, phone: verifiedUser.phone || '', role: verifiedUser.role || 'customer' },
        otp_required: false
      });
    }

    const otp = await createOtp(user.id, "verify_email");
    await sendMail({
      to: email,
      subject: "SabiLinka email verification code",
      text: `Your SabiLinka verification code is ${otp}. It expires in ${OTP_TTL_MINUTES} minutes.`,
      html: `<p>Your SabiLinka verification code is:</p><h2>${otp}</h2><p>It expires in ${OTP_TTL_MINUTES} minutes.</p><p>If you did not request this, you can ignore this email.</p>`
    });
    res.status(201).json({ message: "Verification code sent to your email.", user_id: user.id, otp_required: true, expires_in: OTP_TTL_MINUTES * 60, resend_after: OTP_RESEND_SECONDS });
  } catch (e) {
    console.error("Register:", e);
    res.status(500).json({ error: "Could not create your account. Please try again." });
  }
});

app.post("/api/auth/verify-email", otpLimiter, async (req, res) => {
  const userId = clean(req.body.user_id, 80);
  const otp = clean(req.body.otp, 6);
  if (!userId || !/^\d{6}$/.test(otp)) return res.status(400).json({ error: "Enter the 6-digit OTP." });
  try {
    const result = await checkOtp(userId, "verify_email", otp);
    if (!result.ok) return res.status(400).json({ error: result.error });
    const user = await findUserById(userId);
    if (!user) return res.status(404).json({ error: "Account not found." });
    await pool.query("UPDATE users SET email_verified=true WHERE id=$1", [user.id]);
    const token = signUser(user);
    res.json({ message: "Email verified.", token, user: { id: user.id, name: user.name, email: user.email, phone: user.phone || '', role: user.role || 'customer' } });
  } catch (e) {
    console.error("Verify email:", e);
    const detail = e && e.code === "42703" ? "Your account verification database needs one more update. Please try again after the service restarts."
      : e && e.code === "22P02" ? "That verification session is invalid. Please create the account again."
      : "Could not verify your email. Please try again.";
    res.status(500).json({ error: detail });
  }
});

app.post("/api/auth/resend-otp", otpLimiter, async (req, res) => {
  const userId = clean(req.body.user_id, 80);
  const purpose = clean(req.body.purpose || "verify_email", 30);
  if (!userId || !["verify_email", "reset_password"].includes(purpose)) return res.status(400).json({ error: "Invalid OTP request." });
  try {
    const user = await findUserById(userId);
    if (!user) return res.status(404).json({ error: "Account not found." });
    if (purpose === "verify_email" && user.email_verified) return res.status(400).json({ error: "Email is already verified." });
    const cooldown = await assertOtpCooldown(user.id, purpose);
    if (cooldown > 0) return res.status(429).json({ error: `Please wait ${cooldown} seconds before requesting another OTP.`, resend_after: cooldown });
    const otp = await createOtp(user.id, purpose);
    await sendMail({
      to: user.email,
      subject: purpose === "verify_email" ? "SabiLinka verification code" : "SabiLinka password reset code",
      text: purpose === "verify_email"
        ? `Your verification code is ${otp}. It expires in ${OTP_TTL_MINUTES} minutes.`
        : `Your password reset code is ${otp}. It expires in ${RESET_TTL_MINUTES} minutes.`,
      html: `<p>Your SabiLinka code is:</p><h2>${otp}</h2><p>It expires in ${purpose === "verify_email" ? OTP_TTL_MINUTES : RESET_TTL_MINUTES} minutes.</p>`
    });
    res.json({ message: "OTP sent.", expires_in: (purpose === "verify_email" ? OTP_TTL_MINUTES : RESET_TTL_MINUTES) * 60, resend_after: OTP_RESEND_SECONDS });
  } catch (e) {
    console.error("Resend OTP:", e);
    res.status(500).json({ error: "Could not send OTP." });
  }
});

app.post("/api/auth/forgot-password", otpLimiter, async (req, res) => {
  const email = normalizeEmail(req.body.email);
  if (!validEmail(email)) return res.status(400).json({ error: "Enter a valid email address." });
  try {
    const { rows } = await pool.query("SELECT id,email_verified FROM users WHERE email=$1 LIMIT 1", [email]);
    // Do not reveal whether an email exists.
    if (!rows.length || !rows[0].email_verified) {
      return res.json({ message: "If that email is registered, a reset code has been sent.", generic: true });
    }
    const cooldown = await assertOtpCooldown(rows[0].id, "reset_password");
    if (cooldown > 0) return res.status(429).json({ error: `Please wait ${cooldown} seconds before requesting another reset code.`, resend_after: cooldown });
    const otp = await createOtp(rows[0].id, "reset_password");
    await sendMail({
      to: email,
      subject: "SabiLinka password reset code",
      text: `Your password reset code is ${otp}. It expires in ${RESET_TTL_MINUTES} minutes.`,
      html: `<p>Your SabiLinka password reset code is:</p><h2>${otp}</h2><p>It expires in ${RESET_TTL_MINUTES} minutes.</p>`
    });
    res.json({ message: "If that email is registered, a reset code has been sent.", reset_required: true, user_id: rows[0].id, expires_in: RESET_TTL_MINUTES * 60, resend_after: OTP_RESEND_SECONDS });
  } catch (e) {
    console.error("Forgot password:", e);
    res.status(500).json({ error: "Could not process your request." });
  }
});

app.post("/api/auth/reset-password", otpLimiter, async (req, res) => {
  const userId = clean(req.body.user_id, 80);
  const otp = clean(req.body.otp, 6);
  const password = String(req.body.password || "");
  if (!userId || !/^\d{6}$/.test(otp) || !isStrongPassword(password)) {
    return res.status(400).json({ error: "Enter the 6-digit code and a strong password of at least 8 characters containing a letter and a number." });
  }
  try {
    const result = await checkOtp(userId, "reset_password", otp);
    if (!result.ok) return res.status(400).json({ error: result.error });
    const passwordHash = await hashPassword(password);
    await pool.query("UPDATE users SET password_hash=$1 WHERE id=$2", [passwordHash, userId]);
    const user = await findUserById(userId);
    const token = signUser(user);
    res.json({ message: "Password reset successfully.", token, user: { id: user.id, name: user.name, email: user.email } });
  } catch (e) {
    console.error("Reset password:", e);
    res.status(500).json({ error: "Could not reset your password." });
  }
});

const LOGIN_LOCK_STAGES = [
  { level: 0, failures: 6, durationMs: 60 * 1000, label: "1 minute" },
  { level: 1, failures: 3, durationMs: 10 * 60 * 1000, label: "10 minutes" },
  { level: 2, failures: 3, durationMs: 60 * 60 * 1000, label: "1 hour" },
  { level: 3, failures: 3, durationMs: 24 * 60 * 60 * 1000, label: "1 day" },
  { level: 4, failures: 3, durationMs: null, label: "permanently" }
];

function loginLockStage(level) {
  return LOGIN_LOCK_STAGES[Math.max(0, Math.min(Number(level) || 0, LOGIN_LOCK_STAGES.length - 1))];
}

function formatLoginLockRemaining(lockedUntil) {
  const seconds = Math.max(1, Math.ceil((new Date(lockedUntil).getTime() - Date.now()) / 1000));
  if (seconds < 60) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.ceil(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.ceil(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}

app.post("/api/auth/login", loginLimiter, async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const password = String(req.body.password || "");
  if (!validEmail(email) || !password) return res.status(400).json({ error: "Email and password are required." });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query("SELECT * FROM users WHERE email=$1 LIMIT 1 FOR UPDATE", [email]);

    // Do not reveal whether an email exists. The lockout policy applies only
    // when a real account is found, while unknown emails keep the same generic
    // invalid-credentials response.
    if (!result.rowCount) {
      await client.query("ROLLBACK");
      return res.status(401).json({ error: "Invalid email or password." });
    }

    const account = result.rows[0];
    const now = Date.now();

    if (account.login_blocked) {
      await client.query("ROLLBACK");
      return res.status(423).json({ error: "This account has been permanently blocked after repeated incorrect password attempts. Please contact SabiLinka support." });
    }

    if (account.login_locked_until && new Date(account.login_locked_until).getTime() > now) {
      const remaining = formatLoginLockRemaining(account.login_locked_until);
      await client.query("ROLLBACK");
      return res.status(423).json({ error: `Too many incorrect password attempts. Your account is temporarily locked. Try again in ${remaining}.` });
    }

    const passwordOk = await verifyPassword(password, account.password_hash);
    if (!passwordOk) {
      const stage = loginLockStage(account.login_lock_level);
      const failedAttempts = Number(account.failed_login_attempts || 0) + 1;

      if (failedAttempts >= stage.failures) {
        const nextLevel = Number(account.login_lock_level || 0) + 1;
        if (nextLevel >= LOGIN_LOCK_STAGES.length) {
          await client.query(
            "UPDATE users SET failed_login_attempts=0, login_lock_level=$1, login_locked_until=NULL, login_blocked=TRUE WHERE id=$2",
            [LOGIN_LOCK_STAGES.length, account.id]
          );
          await client.query("COMMIT");
          return res.status(423).json({ error: "This account has been permanently blocked after repeated incorrect password attempts. Please contact SabiLinka support." });
        }

        const nextStage = loginLockStage(nextLevel);
        const lockedUntil = new Date(Date.now() + nextStage.durationMs);
        await client.query(
          "UPDATE users SET failed_login_attempts=0, login_lock_level=$1, login_locked_until=$2 WHERE id=$3",
          [nextLevel, lockedUntil, account.id]
        );
        await client.query("COMMIT");
        return res.status(423).json({ error: `Too many incorrect password attempts. Your account is locked for ${nextStage.label}.` });
      }

      await client.query(
        "UPDATE users SET failed_login_attempts=$1 WHERE id=$2",
        [failedAttempts, account.id]
      );
      await client.query("COMMIT");
      return res.status(401).json({ error: "Invalid email or password." });
    }

    if (!account.email_verified) {
      await client.query("ROLLBACK");
      return res.status(403).json({ error: "Please verify your email before logging in.", user_id: account.id, otp_required: true });
    }

    // A successful login clears the current failed-attempt history and any
    // previous temporary lock stage, so the policy starts fresh next time.
    await client.query(
      "UPDATE users SET failed_login_attempts=0, login_lock_level=0, login_locked_until=NULL WHERE id=$1",
      [account.id]
    );
    await client.query("COMMIT");

    const user = { id: account.id, name: account.name, email: account.email, role: account.role || 'customer', created_at: account.created_at };
    res.json({ token: signUser(user), user });
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch (_) {}
    console.error("Login:", e);
    res.status(500).json({ error: "Could not log you in." });
  } finally {
    client.release();
  }
});

app.get("/api/auth/me", jwtUser, async (req, res) => {
  const user = await findUserById(req.user.id);
  if (!user || !user.email_verified) return res.status(401).json({ error: "Account unavailable." });
  res.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role || 'customer', profile_photo: user.profile_photo_data ? `data:${user.profile_photo_mime || 'image/jpeg'};base64,${user.profile_photo_data}` : null, created_at: user.created_at } });
});

function slugify(value, fallback = "sabilinka") {
  const slug = String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70);
  return slug || fallback;
}

function publicBusinessLink(ownerName, businessName, listingId) {
  const ownerSlug = slugify(ownerName, "sabilinka-user");
  const businessBase = slugify(businessName, "business");
  const suffix = String(listingId || "").replace(/-/g, "").slice(0, 8).toLowerCase();
  const businessSlug = `${businessBase}${suffix ? `-${suffix}` : ""}`;
  return { ownerSlug, businessSlug };
}

async function ensurePublicBusinessLink(client, listing) {
  if (listing.public_owner_slug && listing.public_business_slug) {
    return { ownerSlug: listing.public_owner_slug, businessSlug: listing.public_business_slug };
  }
  let ownerName = listing.name;
  if (listing.owner_user_id) {
    const owner = await client.query("SELECT name FROM users WHERE id=$1 LIMIT 1", [listing.owner_user_id]);
    if (owner.rowCount && owner.rows[0].name) ownerName = owner.rows[0].name;
  }
  const base = publicBusinessLink(ownerName, listing.name, listing.id);
  let ownerSlug = base.ownerSlug;
  let businessSlug = base.businessSlug;
  for (let i = 0; i < 6; i++) {
    try {
      const suffix = i ? `-${i + 1}` : "";
      businessSlug = `${base.businessSlug}${suffix}`;
      await client.query(
        "UPDATE listings SET public_owner_slug=$1, public_business_slug=$2 WHERE id=$3",
        [ownerSlug, businessSlug, listing.id]
      );
      return { ownerSlug, businessSlug };
    } catch (e) {
      if (e.code !== "23505" || i === 5) throw e;
    }
  }
}

async function upsertReferralCode(client, listing) {
  let code = makeReferralCode();
  for (let i = 0; i < 8; i++) {
    try {
      await client.query(
        "INSERT INTO referral_codes(code,owner_listing_id,owner_user_id,owner_email,owner_name) VALUES($1,$2,$3,$4,$5)",
        [code, listing.id, listing.owner_user_id || null, listing.email, listing.name]
      );
      return code;
    } catch (e) {
      if (e.code !== "23505" || i === 7) throw e;
      code = makeReferralCode();
    }
  }
}

async function savePortfolioImages(client, images, listingId, paymentReference=null) {
  const items = validatePortfolioImages(images);
  for (const item of items) {
    await client.query(
      `INSERT INTO listing_portfolio_images(listing_id,payment_reference,image_data,mime_type)
       VALUES($1,$2,$3,$4)`, [listingId || null, paymentReference || null, item.data, item.mime]
    );
  }
}
async function attachPortfolioImages(client, listingId, paymentReference) {
  await client.query(`UPDATE listing_portfolio_images SET listing_id=$1 WHERE payment_reference=$2`, [listingId, paymentReference]);
}

async function createLaunchPromoListing({ body, ownerUserId }) {
  if (!isLaunchPromoActive()) {
    throw Object.assign(new Error("The free 2-month launch promotion is not currently active."), { status: 410 });
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query(
      `SELECT id FROM listings WHERE (owner_user_id=$1 AND $1 IS NOT NULL) OR LOWER(email)=LOWER($2) LIMIT 1 FOR UPDATE`,
      [ownerUserId || null, body.email]
    );
    if (existing.rowCount) {
      throw Object.assign(new Error("Your free launch listing has already been used. Renew your existing listing after it expires."), { status: 400 });
    }
    let referralOwnerCode = null;
    const enteredCode = clean(body.referral_code, 30).toUpperCase();
    if (enteredCode) {
      const ref = await client.query("SELECT * FROM referral_codes WHERE code=$1 FOR UPDATE", [enteredCode]);
      if (!ref.rowCount) throw Object.assign(new Error("Referral code not found."), { status: 400 });
      const owner = ref.rows[0];
      const sameUser = owner.owner_user_id && ownerUserId && owner.owner_user_id === ownerUserId;
      const sameEmail = owner.owner_email.toLowerCase() === normalizeEmail(body.email);
      if (!sameUser && !sameEmail) referralOwnerCode = enteredCode;
    }
    const listing = await client.query(
      `INSERT INTO listings
       (name,category,city,state,description,email,owner_user_id,payment_amount,payment_status,referral_code_used,referral_code_owner,status,listing_expires_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,0,'free_launch',$8,$9,'pending',NOW() + INTERVAL '2 months') RETURNING *`,
      [clean(body.name,100), clean(body.category,60), clean(body.city,60), clean(body.state,80),
       clean(body.description,1000), normalizeEmail(body.email), ownerUserId || null, enteredCode || null, referralOwnerCode]
    );
    await savePortfolioImages(client, body.portfolio_images, listing.rows[0].id, null);
    const publicLink = await ensurePublicBusinessLink(client, listing.rows[0]);
    if (referralOwnerCode) {
      const ownerRow = (await client.query("SELECT owner_user_id,owner_email FROM referral_codes WHERE code=$1 LIMIT 1", [referralOwnerCode])).rows[0];
      const referredUserId = ownerUserId;
      const referredEmail = normalizeEmail(body.email);
      const prior = ownerRow?.owner_user_id
        ? await client.query(`SELECT 1 FROM listings WHERE referral_code_owner IN (SELECT code FROM referral_codes WHERE owner_user_id=$1) AND (owner_user_id=$2 OR (owner_user_id IS NULL AND LOWER(email)=LOWER($3))) LIMIT 1`, [ownerRow.owner_user_id, referredUserId, referredEmail])
        : await client.query(`SELECT 1 FROM listings WHERE referral_code_owner IN (SELECT code FROM referral_codes WHERE LOWER(owner_email)=LOWER($1)) AND LOWER(email)=LOWER($2) LIMIT 1`, [ownerRow?.owner_email || '', referredEmail]);
      if (!prior.rowCount) {
        await client.query(`UPDATE referral_codes SET successful_referrals=successful_referrals+1, free_credits=free_credits + CASE WHEN MOD(successful_referrals+1,5)=0 THEN 1 ELSE 0 END WHERE code=$1`, [referralOwnerCode]);
      }
    }
    const ownCode = await upsertReferralCode(client, listing.rows[0]);
    await client.query("COMMIT");
    return { listing: listing.rows[0], ownCode, publicLink };
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

async function createFreeListing({ body, ownerUserId }) {
  const referralCode = clean(body.referral_code, 30).toUpperCase();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const ref = await client.query("SELECT * FROM referral_codes WHERE code=$1 FOR UPDATE", [referralCode]);
    if (!ref.rowCount) throw Object.assign(new Error("Referral code not found."), { status: 400 });
    const owner = ref.rows[0];
    const sameOwner = (owner.owner_user_id && ownerUserId && owner.owner_user_id === ownerUserId) ||
      owner.owner_email.toLowerCase() === normalizeEmail(body.email);
    if (!sameOwner) {
      throw Object.assign(new Error("Only the owner of a free listing credit can redeem that credit."), { status: 400 });
    }
    if (Number(owner.free_credits) < 1) {
      throw Object.assign(new Error("This referral code has no free listing credit."), { status: 400 });
    }
    const listing = await client.query(
      `INSERT INTO listings
       (name,category,city,state,description,email,owner_user_id,payment_amount,payment_status,referral_code_used,status,listing_expires_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,0,'free_referral',$8,'pending',NOW() + INTERVAL '2 months') RETURNING *`,
      [clean(body.name,100), clean(body.category,60), clean(body.city,60), clean(body.state,80),
       clean(body.description,1000), normalizeEmail(body.email), ownerUserId || null, referralCode]
    );
    await savePortfolioImages(client, body.portfolio_images, listing.rows[0].id, null);
    const publicLink = await ensurePublicBusinessLink(client, listing.rows[0]);
    await client.query("UPDATE referral_codes SET free_credits=free_credits-1 WHERE code=$1", [referralCode]);
    const ownCode = await upsertReferralCode(client, listing.rows[0]);
    await client.query("COMMIT");
    return { listing: listing.rows[0], ownCode, publicLink };
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

function decodeDataImage(photo, maxBytes, label) {
  if (typeof photo !== "string" || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo)) {
    throw Object.assign(new Error(`${label} must be a JPG, PNG or WebP image.`), { status: 400 });
  }
  const comma = photo.indexOf(",");
  const mime = photo.slice(5, photo.indexOf(";"));
  const data = photo.slice(comma + 1);
  let buffer;
  try { buffer = Buffer.from(data, "base64"); } catch {
    throw Object.assign(new Error(`${label} is not a valid image.`), { status: 400 });
  }
  if (!buffer.length || buffer.length > maxBytes) {
    throw Object.assign(new Error(`${label} is too large.`), { status: 400 });
  }
  const isJpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng = buffer.length >= 8 && buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const isWebp = buffer.length >= 12 && buffer.toString("ascii",0,4) === "RIFF" && buffer.toString("ascii",8,12) === "WEBP";
  const validMagic = (mime === "image/jpeg" && isJpeg) || (mime === "image/png" && isPng) || (mime === "image/webp" && isWebp);
  if (!validMagic) throw Object.assign(new Error(`${label} file contents do not match the declared image type.`), { status: 400 });
  return { data: buffer.toString("base64"), mime };
}

function validateProfilePhoto(photo) {
  if (!photo) return null;
  return decodeDataImage(photo, 180000, "Profile photo");
}

function validatePortfolioImages(images) {
  if (!Array.isArray(images) || images.length < 1 || images.length > 3) {
    throw Object.assign(new Error("Please upload 1 to 3 photos of your previous work."), { status: 400 });
  }
  return images.map((item) => decodeDataImage(item, 180000, "Portfolio photo"));
}

async function validateListingBody(body = {}) {
  // Keep the validated portfolio payload when returning the sanitized body.
  // Previously this function validated body.portfolio_images but then dropped
  // that property from `out`. The free-launch route subsequently passed the
  // sanitized object to createLaunchPromoListing(), which caused
  // savePortfolioImages() to receive undefined and reject a photo that had
  // already been selected/cropped in the browser.
  const out = {
    name: clean(body.name, 100),
    category: clean(body.category, 60),
    city: clean(body.city, 60),
    state: clean(body.state, 80),
    description: clean(body.description, 1000),
    email: normalizeEmail(body.email),
    referral_code: clean(body.referral_code, 30).toUpperCase(),
    portfolio_images: body.portfolio_images
  };
  if (!out.name || !out.category || !out.city || !validEmail(out.email)) {
    throw Object.assign(new Error("Business name, category, city and a valid email are required."), { status: 400 });
  }
  if (out.state && !popularStates.includes(out.state)) {
    throw Object.assign(new Error("Please choose a valid Nigerian state."), { status: 400 });
  }
  if (!acceptedCategories.has(out.category)) {
    throw Object.assign(new Error("Please choose a valid service category."), { status: 400 });
  }
  // Validate the raw data-URI array and keep it on the returned sanitized body
  // so the persistence layer receives the exact photos that were validated.
  validatePortfolioImages(out.portfolio_images);
  return out;
}

async function submitFreeLaunchListing(req, res) {
  if (!isLaunchPromoActive()) {
    return res.status(410).json({ error: "The free 2-month launch promotion is not currently active." });
  }
  try {
    const body = await validateListingBody(req.body);
    // Listing ownership is tied to the authenticated, verified account.
    // Do not trust an email supplied by the browser to establish ownership.
    if (!req.user || !['customer','worker'].includes(req.user.account_role) || !req.user.email_verified || !req.user.id) {
      return res.status(401).json({ error: "Please log in and verify your email before listing a business." });
    }
    if (normalizeEmail(req.user.email) !== body.email) {
      return res.status(403).json({ error: "The business email must match your verified account email." });
    }
    const ownerUserId = req.user.id;
    const result = await createLaunchPromoListing({ body, ownerUserId });
    return res.json({
      free: true,
      promo: "launch",
      redirect_url: `/list-business.html?promo=launch&ref=${encodeURIComponent(result.ownCode)}&business=${encodeURIComponent(`/business/${result.publicLink.ownerSlug}/${result.publicLink.businessSlug}`)}`
    });
  } catch (e) {
    console.error("Free launch listing:", e);
    return res.status(e.status || 500).json({ error: e.message || "Could not submit your free listing." });
  }
}

// Listing payment boundary: during the September 4–November 4 launch promo,
// the listing flow NEVER initializes Paystack and always creates payment_status=free_launch.
// PAYSTACK_SECRET_KEY is deliberately not consulted by this route.
app.post("/api/listing/free-launch", jwtUser, paymentLimiter, submitFreeLaunchListing);
// Backward-compatible alias for older deployed front-end files. Despite the legacy URL,
// this handler is a free-listing submission only and can never initialize Paystack.
app.post("/api/payment/initialize", jwtUser, paymentLimiter, submitFreeLaunchListing);

// Legacy listing-payment verification is intentionally disabled during the free launch promotion.
async function processVerifiedPayment() { throw new Error("Listing payments are disabled during the launch promotion."); }
async function verifyPaystackReference() { throw new Error("Listing payments are disabled during the launch promotion."); }

app.post('/api/payment/renew-listing', jwtUser, paymentLimiter, async (req, res) => {
  return res.status(410).json({ error: "Paid renewals are temporarily disabled. SabiLinka is running a free launch promotion from September 4 to November 4, 2026." });
});

app.get("/payment/callback", (req, res) => res.redirect("/list-business.html?promo=launch"));
app.get("/api/listings/:id", async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT l.id,l.name,l.category,l.city,l.state,l.description,l.featured,l.verified,l.rating,l.reviews,
              l.created_at,l.listing_expires_at,l.latitude,l.longitude,
              EXISTS (SELECT 1 FROM availability av WHERE av.user_id=u.id AND av.available=true AND av.weekday=EXTRACT(DOW FROM (CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Lagos'))::int AND (av.start_time IS NULL OR (CURRENT_TIME AT TIME ZONE 'Africa/Lagos') >= av.start_time) AND (av.end_time IS NULL OR (CURRENT_TIME AT TIME ZONE 'Africa/Lagos') <= av.end_time)) AS available_now,
              COALESCE(u.role,'customer') AS owner_role,
              CASE WHEN u.profile_photo_data IS NOT NULL THEN 'data:' || COALESCE(u.profile_photo_mime,'image/jpeg') || ';base64,' || u.profile_photo_data ELSE NULL END AS profile_photo
       FROM listings l
       LEFT JOIN LATERAL (
         SELECT uu.*
         FROM users uu
         WHERE uu.id=l.owner_user_id
            OR (uu.role='worker' AND LOWER(uu.email)=LOWER(l.email))
         ORDER BY CASE WHEN uu.role='worker' THEN 0 ELSE 1 END,
                  CASE WHEN uu.id=l.owner_user_id THEN 0 ELSE 1 END,
                  uu.created_at DESC
         LIMIT 1
       ) u ON TRUE
       WHERE l.id=$1 AND l.status='approved'
         AND l.payment_status IN ('paid','free_referral','free_launch')
         AND (l.listing_expires_at IS NULL OR l.listing_expires_at > NOW())
       LIMIT 1`, [req.params.id]);
    if(!rows.length) return res.status(404).json({error:"Listing not found or unavailable."});
    res.json(rows[0]);
  } catch(e) {
    console.error("Listing lookup failed:", e);
    res.status(500).json({error:"Could not load this profile."});
  }
});

async function refreshListingReputation(listingId) {
  if (!listingId) return;
  await pool.query(`
    UPDATE listings l SET
      rating = COALESCE((SELECT ROUND(AVG(r.rating)::numeric,1) FROM reviews r WHERE r.listing_id=l.id),0),
      reviews = COALESCE((SELECT COUNT(*) FROM reviews r WHERE r.listing_id=l.id),0),
      cancellation_rate = COALESCE((
        SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE b.status='cancelled') /
          NULLIF(COUNT(*) FILTER (WHERE b.status IN ('accepted','rejected','completed','cancelled')),0), 2)
        FROM bookings b WHERE b.worker_user_id=COALESCE(l.owner_user_id,(SELECT u.id FROM users u WHERE u.role='worker' AND LOWER(u.email)=LOWER(l.email) LIMIT 1))
      ),0),
      trust_score = LEAST(100, GREATEST(0, ROUND(
        (COALESCE((SELECT AVG(r.rating) FROM reviews r WHERE r.listing_id=l.id),0) / 5.0) * 35
        + LEAST(COALESCE((SELECT COUNT(*) FROM reviews r WHERE r.listing_id=l.id),0),50) / 50.0 * 20
        + LEAST(COALESCE(l.completed_jobs,0),100) / 100.0 * 20
        + LEAST(COALESCE(l.response_rate,0),100) / 100.0 * 10
        + CASE WHEN l.verified THEN 15 ELSE 0 END
      )::int))
    WHERE l.id=$1`, [listingId]);
}

// Public trust profile: transparent reputation signals, never fake reviews or inflated counts.
app.get("/api/listings/:id/trust", async (req, res) => {
  try {
    const q = await pool.query(`
      SELECT l.id,l.name,l.rating,l.reviews,l.verified,l.verification_status,l.verification_level,
             l.completed_jobs,l.response_rate,l.response_time_minutes,l.cancellation_rate,l.years_experience,l.trust_score,
             u.email_verified
      FROM listings l
      LEFT JOIN users u ON u.id=l.owner_user_id
      WHERE l.id=$1 LIMIT 1`, [req.params.id]);
    if (!q.rowCount) return res.status(404).json({error:"Professional not found."});
    const l=q.rows[0];
    const b=await pool.query(`
      SELECT
        COUNT(*) FILTER (WHERE rating=5)::int AS five,
        COUNT(*) FILTER (WHERE rating=4)::int AS four,
        COUNT(*) FILTER (WHERE rating=3)::int AS three,
        COUNT(*) FILTER (WHERE rating=2)::int AS two,
        COUNT(*) FILTER (WHERE rating=1)::int AS one
      FROM reviews WHERE listing_id=$1`, [req.params.id]);
    const r=b.rows[0]||{};
    const reviewCount=Number(l.reviews||0);
    const rating=Number(l.rating||0);
    const score=Math.min(100,Math.round(
      (rating/5)*35 + Math.min(reviewCount,50)/50*20 +
      Math.min(Number(l.completed_jobs||0),100)/100*20 +
      Math.min(Number(l.response_rate||0),100)/100*10 + (l.verified?15:0)
    ))
    let level=l.verification_level||"unverified";
    if(l.verified) level="identity_verified";
    const badges=[];
    if(l.email_verified) badges.push({key:"email_verified",label:"Email Verified"});
    if(l.verified) badges.push({key:"identity_verified",label:"Identity Verified"});
    if(Number(l.completed_jobs||0)>=25) badges.push({key:"proven",label:"25+ Completed Jobs"});
    if(rating>=4.5 && reviewCount>=10) badges.push({key:"top_rated",label:"Top Rated"});
    if(Number(l.response_rate||0)>=90) badges.push({key:"responsive",label:"Highly Responsive"});
    res.json({
      trust_score:score,
      verification_level:level,
      verification_status:l.verification_status||"unverified",
      rating, reviews:reviewCount,
      completed_jobs:Number(l.completed_jobs||0),
      response_rate:Number(l.response_rate||0),
      response_time_minutes:l.response_time_minutes==null?null:Number(l.response_time_minutes),
      cancellation_rate:Number(l.cancellation_rate||0),
      years_experience:l.years_experience==null?null:Number(l.years_experience),
      breakdown:{five:Number(r.five||0),four:Number(r.four||0),three:Number(r.three||0),two:Number(r.two||0),one:Number(r.one||0)},
      badges
    });
  } catch(e) {
    console.error("Trust profile failed:",e);
    res.status(500).json({error:"Could not load trust information."});
  }
});

app.get("/api/professional/:id", async (req, res) => {
  try {
    // Prefer the listing's owner_user_id, but keep older listings usable when
    // owner_user_id is missing by matching the listing email to the worker account.
    // This is important for profile photos added after a listing was created.
    const { rows } = await pool.query(
      `SELECT l.id,l.name,l.category,l.city,l.state,l.description,l.verified,l.featured,l.rating,l.reviews,l.created_at,l.listing_expires_at,
              l.starting_price_kobo,l.service_area,l.emergency_available,l.completed_jobs,l.response_rate,l.pro_until,l.verification_status,l.verification_requested_at,
              l.verification_level,l.trust_score,l.response_time_minutes,l.cancellation_rate,l.years_experience,
              u.id AS worker_id,u.name AS worker_name,u.email AS worker_email,u.role AS worker_role,
              CASE WHEN u.profile_photo_data IS NOT NULL AND length(u.profile_photo_data)>0
                   THEN 'data:' || COALESCE(u.profile_photo_mime,'image/jpeg') || ';base64,' || u.profile_photo_data
                   ELSE NULL END AS profile_photo
       FROM listings l
       LEFT JOIN LATERAL (
         SELECT uu.*
         FROM users uu
         WHERE uu.id=l.owner_user_id OR LOWER(uu.email)=LOWER(l.email)
         ORDER BY CASE WHEN uu.id=l.owner_user_id THEN 0 ELSE 1 END, uu.created_at DESC
         LIMIT 1
       ) u ON TRUE
       WHERE l.id=$1 AND l.status='approved' AND l.payment_status IN ('paid','free_referral','free_launch')
         AND (l.listing_expires_at IS NULL OR l.listing_expires_at > NOW())
       ORDER BY CASE WHEN u.id=l.owner_user_id THEN 0 ELSE 1 END, u.created_at DESC
       LIMIT 1`,
      [req.params.id]
    );
    if(!rows.length) return res.status(404).json({error:"Professional not found."});
    res.json(rows[0]);
  } catch(e) {
    console.error("Professional lookup failed",e);
    res.status(500).json({error:"Could not load professional."});
  }
});

app.get("/api/professional/:id/portfolio", async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT p.id,p.image_data,p.mime_type
       FROM listing_portfolio_images p JOIN listings l ON l.id=p.listing_id
       JOIN users u ON u.id=l.owner_user_id
          OR (l.owner_user_id IS NULL AND LOWER(u.email)=LOWER(l.email))
       WHERE p.listing_id=$1 AND l.status='approved' AND l.payment_status IN ('paid','free_referral','free_launch')
       ORDER BY p.created_at ASC`, [req.params.id]
    );
    res.json(rows.map(x=>({id:x.id,src:`data:${x.mime_type};base64,${x.image_data}`})));
  } catch(e) {
    console.error("Professional portfolio lookup failed",e);
    res.status(500).json({error:"Could not load professional portfolio."});
  }
});

app.get("/api/business/:ownerSlug/:businessSlug", async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT l.id,l.name,l.category,l.city,l.state,l.description,l.verified,l.featured,l.rating,l.reviews,l.created_at,l.listing_expires_at,
              l.public_owner_slug,l.public_business_slug,
              (SELECT COUNT(*)::int FROM listing_portfolio_images p WHERE p.listing_id=l.id) AS portfolio_count
       FROM listings l LEFT JOIN users u ON u.id=l.owner_user_id
       WHERE COALESCE(l.public_owner_slug, regexp_replace(lower(COALESCE(u.name,l.name)),'[^a-z0-9]+','-','g'))=$1
         AND COALESCE(l.public_business_slug, regexp_replace(lower(l.name),'[^a-z0-9]+','-','g') || '-' || substr(replace(l.id::text,'-',''),1,8))=$2
         AND l.status='approved' AND l.payment_status IN ('paid','free_referral','free_launch')
         AND (l.listing_expires_at IS NULL OR l.listing_expires_at > NOW()) LIMIT 1`,
      [req.params.ownerSlug, req.params.businessSlug]
    );
    if (!rows.length) {
      const expired = await pool.query(
        `SELECT l.id,l.listing_expires_at,l.status
           FROM listings l LEFT JOIN users u ON u.id=l.owner_user_id
          WHERE COALESCE(l.public_owner_slug, regexp_replace(lower(COALESCE(u.name,l.name)),'[^a-z0-9]+','-','g'))=$1
            AND COALESCE(l.public_business_slug, regexp_replace(lower(l.name),'[^a-z0-9]+','-','g') || '-' || substr(replace(l.id::text,'-',''),1,8))=$2
          LIMIT 1`,
        [req.params.ownerSlug, req.params.businessSlug]
      );
      if (expired.rows[0] && expired.rows[0].listing_expires_at && new Date(expired.rows[0].listing_expires_at) <= new Date() && expired.rows[0].status === "approved") {
        return res.status(410).json({ error: "This business listing has expired. The owner needs to renew the ₦5,000 listing payment.", expired: true, listing_expires_at: expired.rows[0].listing_expires_at });
      }
      return res.status(404).json({ error: "Business not found." });
    }
    res.json(rows[0]);
  } catch (e) {
    console.error("Public business link lookup failed", e);
    res.status(500).json({ error: "Server error." });
  }
});

app.get("/api/business/:ownerSlug/:businessSlug/portfolio", async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT p.id,p.image_data,p.mime_type
       FROM listing_portfolio_images p
       JOIN listings l ON l.id=p.listing_id
       LEFT JOIN users u ON u.id=l.owner_user_id
       WHERE COALESCE(l.public_owner_slug, regexp_replace(lower(COALESCE(u.name,l.name)),'[^a-z0-9]+','-','g'))=$1
         AND COALESCE(l.public_business_slug, regexp_replace(lower(l.name),'[^a-z0-9]+','-','g') || '-' || substr(replace(l.id::text,'-',''),1,8))=$2
         AND l.status='approved' AND l.payment_status IN ('paid','free_referral','free_launch')
       ORDER BY p.created_at ASC`,
      [req.params.ownerSlug, req.params.businessSlug]
    );
    res.json(rows.map(x => ({id:x.id, src:`data:${x.mime_type};base64,${x.image_data}`})));
  } catch (e) {
    console.error("Public portfolio link lookup failed", e);
    res.status(500).json({error:"Could not load portfolio."});
  }
});

app.get("/api/business/:id", async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT l.id,l.name,l.category,l.city,l.state,l.description,l.verified,l.featured,l.rating,l.reviews,l.created_at,l.listing_expires_at,
              (SELECT COUNT(*)::int FROM listing_portfolio_images p WHERE p.listing_id=l.id) AS portfolio_count
       FROM listings l WHERE l.id=$1 AND l.status='approved' AND l.payment_status IN ('paid','free_referral','free_launch')
         AND (l.listing_expires_at IS NULL OR l.listing_expires_at > NOW()) LIMIT 1`,
      [req.params.id]
    );
    if (!rows.length) {
      const expired = await pool.query(
        `SELECT listing_expires_at,status FROM listings WHERE id=$1 LIMIT 1`,
        [req.params.id]
      );
      if (expired.rows[0] && expired.rows[0].listing_expires_at && new Date(expired.rows[0].listing_expires_at) <= new Date() && expired.rows[0].status === "approved") {
        return res.status(410).json({ error: "This business listing has expired. The owner needs to renew the ₦5,000 listing payment.", expired: true, listing_expires_at: expired.rows[0].listing_expires_at });
      }
      return res.status(404).json({ error: "Business not found." });
    }
    res.json(rows[0]);
  } catch {
    res.status(500).json({ error: "Server error." });
  }
});
app.get("/api/business/:id/portfolio", async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT p.id,p.image_data,p.mime_type FROM listing_portfolio_images p
       JOIN listings l ON l.id=p.listing_id
       WHERE p.listing_id=$1 AND l.status='approved' AND l.payment_status IN ('paid','free_referral','free_launch')
       ORDER BY p.created_at ASC`,
      [req.params.id]
    );
    res.json(rows.map(x => ({id:x.id, src:`data:${x.mime_type};base64,${x.image_data}`})));
  } catch (e) { console.error(e); res.status(500).json({error:"Could not load portfolio."}); }
});
app.get("/home.html", (req, res) => res.redirect(301, "/"));
app.get("/login.html", (req, res) => res.redirect(301, "/login"));
app.get("/signup.html", (req, res) => res.redirect(301, "/signup"));
app.get("/dashboard", (req, res) => res.sendFile(path.join(__dirname, "public", "dashboard.html")));
app.get("/worker", (req, res) => res.sendFile(path.join(__dirname, "public", "worker.html")));
function sendDynamicBusinessPage(req, res) {
  const file = path.join(__dirname, "public", "business.html");
  require("fs").readFile(file, "utf8", (err, html) => {
    if (err) return res.status(500).send("Could not load business page.");
    const withBase = html.replace(/<head>/i, '<head><base href="/">');
    res.type("html").send(withBase);
  });
}
app.get("/business/:ownerSlug/:businessSlug", sendDynamicBusinessPage);
app.get("/business/:id", sendDynamicBusinessPage);


app.get('/api/push/public-key', (req,res)=>{
  if(!pushEnabled) return res.status(503).json({error:'Phone notifications are not configured yet.'});
  res.set('Cache-Control','public, max-age=3600');
  res.json({publicKey:VAPID_PUBLIC_KEY});
});

app.get('/api/push/status', jwtUser, async(req,res)=>{
  try {
    const q=await pool.query('SELECT COUNT(*)::int AS count FROM push_subscriptions WHERE user_id=$1',[req.user.id]);
    res.json({configured:pushEnabled,subscribed:q.rows[0].count>0,subscriptions:q.rows[0].count});
  } catch(e) {
    res.status(500).json({error:'Could not check phone notification status.'});
  }
});

app.post('/api/push/test', jwtUser, async(req,res)=>{
  if(!pushEnabled) return res.status(503).json({error:'Phone notifications are not configured yet.'});
  try {
    const q=await pool.query('SELECT COUNT(*)::int AS count FROM push_subscriptions WHERE user_id=$1',[req.user.id]);
    if(!q.rows[0].count) return res.status(400).json({error:'This phone is not subscribed to SabiLinka notifications yet.'});
    const result=await sendWebPush(req.user.id,'SabiLinka • Notifications Enabled','You are all set. We will notify you about new bookings, messages and location requests.',{type:'notification_setup',url:'/notifications.html'});
    if(!result.sent) return res.status(502).json({error:'The phone subscription is saved, but the push service did not accept the notification. Please enable notifications again on this phone.'});
    res.json({ok:true,delivery:result});
  } catch(e) {
    console.error('Push test:',e);
    res.status(500).json({error:'Could not send the test notification.'});
  }
});

app.post('/api/push/subscribe', jwtUser, async(req,res)=>{
  try {
    const sub=req.body?.subscription || req.body;
    if(!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) return res.status(400).json({error:'Invalid push subscription.'});
    await pool.query(`
      INSERT INTO push_subscriptions(user_id,endpoint,p256dh,auth,user_agent,updated_at)
      VALUES($1,$2,$3,$4,$5,NOW())
      ON CONFLICT(user_id,endpoint) DO UPDATE SET p256dh=EXCLUDED.p256dh,auth=EXCLUDED.auth,user_agent=EXCLUDED.user_agent,updated_at=NOW()`,
      [req.user.id,sub.endpoint,String(sub.keys.p256dh),String(sub.keys.auth),String(req.get('user-agent')||'').slice(0,500)]
    );
    res.json({ok:true});
  } catch(e) { console.error('Push subscribe:',e); res.status(500).json({error:'Could not save notification permission.'}); }
});

app.delete('/api/push/subscribe', jwtUser, async(req,res)=>{
  try {
    const endpoint=String(req.body?.endpoint||'');
    if(endpoint) await pool.query('DELETE FROM push_subscriptions WHERE user_id=$1 AND endpoint=$2',[req.user.id,endpoint]);
    else await pool.query('DELETE FROM push_subscriptions WHERE user_id=$1',[req.user.id]);
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:'Could not disable phone notifications.'}); }
});

const chatUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const allowed = new Set([
      "application/pdf", "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.ms-excel",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "text/plain", "text/csv",
      "image/jpeg", "image/png", "image/webp",
      "application/zip"
    ]);
    if (!allowed.has(file.mimetype)) return cb(new Error("That document type is not supported. Use PDF, Word, Excel, text, ZIP, or an image."));
    const b = file.buffer || Buffer.alloc(0);
    const isPdf = b.subarray(0,5).toString("ascii") === "%PDF-";
    const isZip = b.length >= 4 && b.subarray(0,4).equals(Buffer.from([0x50,0x4b,0x03,0x04]));
    const isJpeg = b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    const isPng = b.length >= 8 && b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    const isWebp = b.length >= 12 && b.toString("ascii",0,4) === "RIFF" && b.toString("ascii",8,12) === "WEBP";
    if ((file.mimetype === "application/pdf" && !isPdf) ||
        (file.mimetype === "application/zip" && !isZip) ||
        (file.mimetype === "image/jpeg" && !isJpeg) ||
        (file.mimetype === "image/png" && !isPng) ||
        (file.mimetype === "image/webp" && !isWebp)) {
      return cb(new Error("The uploaded file contents do not match its file type."));
    }
    cb(null, true);
  }
});

function chatMessagePayload(row) {
  return {
    id: row.id, body: row.body || '', created_at: row.created_at, sender_user_id: row.sender_user_id,
    attachment_name: row.attachment_name || null, attachment_mime: row.attachment_mime || null,
    attachment_size: row.attachment_size || null, delivered_at: row.delivered_at || null,
    read_at: row.read_at || null, edited_at: row.edited_at || null
  };
}

app.post("/api/chat/conversations", jwtUser, async (req, res) => {
  const listingId = clean(req.body.listing_id, 80);
  const initialMessage = clean(req.body.message, 2000);
  const serviceAddress = clean(req.body.service_address, 500);
  const latitudeRaw = req.body.latitude;
  const longitudeRaw = req.body.longitude;
  const latitude = latitudeRaw === null || latitudeRaw === undefined || latitudeRaw === '' ? null : Number(latitudeRaw);
  const longitude = longitudeRaw === null || longitudeRaw === undefined || longitudeRaw === '' ? null : Number(longitudeRaw);
  if (!listingId) return res.status(400).json({ error: "Listing is required." });
  if (!initialMessage) return res.status(400).json({ error: "Message is required." });
  if (!serviceAddress) return res.status(400).json({ error: "Please provide the full service address." });
  if ((latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) ||
      (longitude !== null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180))) {
    return res.status(400).json({ error: "The selected service location is invalid." });
  }
  try {
    const { rows } = await pool.query(
      `SELECT l.id, l.name, l.owner_user_id, l.email, l.status, l.payment_status,
              COALESCE(l.owner_user_id, u.id) AS resolved_worker_id,
              u.name AS resolved_worker_name, u.role AS resolved_owner_role
       FROM listings l
       LEFT JOIN users u ON LOWER(u.email)=LOWER(l.email)
       WHERE l.id=$1 LIMIT 1`, [listingId]
    );
    if (!rows.length || rows[0].status !== "approved" || !["paid","free_referral","free_launch"].includes(rows[0].payment_status))
      return res.status(404).json({ error: "This professional is not available." });
    const workerId = rows[0].resolved_worker_id || rows[0].owner_user_id;
    if (!workerId) return res.status(400).json({ error: "This professional has not linked a registered account for chat yet." });
    if (!rows[0].owner_user_id) {
      await pool.query('UPDATE listings SET owner_user_id=$1 WHERE id=$2', [workerId, listingId]);
    }
    if (String(workerId) === String(req.user.id)) return res.status(400).json({ error: "You cannot message your own listing." });

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const conv = await client.query(
        `INSERT INTO conversations(listing_id,customer_user_id,worker_user_id,service_address,latitude,longitude)
         VALUES($1,$2,$3,$4,$5,$6)
         ON CONFLICT(listing_id,customer_user_id) DO UPDATE SET worker_user_id=EXCLUDED.worker_user_id,
           service_address=EXCLUDED.service_address, latitude=EXCLUDED.latitude, longitude=EXCLUDED.longitude
         RETURNING id`, [listingId, req.user.id, workerId, serviceAddress, latitude, longitude]
      );
      const conversationId = conv.rows[0].id;
      const msg = await client.query(
        `INSERT INTO chat_messages(conversation_id,sender_user_id,body)
         VALUES($1,$2,$3) RETURNING id,body,created_at`, [conversationId, req.user.id, initialMessage]
      );
      await client.query("COMMIT");
      notify(workerId,'message','New SabiLinka message',`You received a new message from ${req.user.name || 'a customer'}.`,{conversation_id:conversationId,url:`/chat.html?conversation=${conversationId}`});
      res.json({ conversation_id: conversationId, message: msg.rows[0] });
    } catch (e) {
      await client.query("ROLLBACK"); throw e;
    } finally { client.release(); }
  } catch (e) {
    console.error("Chat create:", e);
    res.status(500).json({ error: "Could not start the chat." });
  }
});

app.get("/api/chat/conversations", jwtUser, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT c.id, c.listing_id, c.created_at, c.service_address, c.latitude, c.longitude, l.name AS listing_name,
              CASE WHEN c.customer_user_id=$1 THEN 'customer' ELSE 'worker' END AS role,
              u.name AS other_name, lm.body AS last_message, lm.created_at AS last_message_at
       FROM conversations c
       LEFT JOIN listings l ON l.id=c.listing_id
       JOIN users u ON u.id=CASE WHEN c.customer_user_id=$1 THEN c.worker_user_id ELSE c.customer_user_id END
       LEFT JOIN LATERAL (SELECT body,created_at FROM chat_messages WHERE conversation_id=c.id ORDER BY created_at DESC LIMIT 1) lm ON TRUE
       WHERE c.customer_user_id=$1 OR c.worker_user_id=$1
       ORDER BY COALESCE(lm.created_at,c.created_at) DESC`, [req.user.id]
    );
    res.json(rows);
  } catch { res.status(500).json({ error: "Could not load chats." }); }
});

app.get("/api/chat/conversations/:id/messages", jwtUser, async (req, res) => {
  try {
    const { rows: c } = await pool.query(
      `SELECT id,listing_id,service_address,latitude,longitude,
              CASE WHEN customer_user_id=$2 THEN worker_user_id ELSE customer_user_id END AS other_user_id
       FROM conversations WHERE id=$1 AND (customer_user_id=$2 OR worker_user_id=$2) LIMIT 1`,
      [req.params.id, req.user.id]
    );
    if (!c.length) return res.status(404).json({ error: "Chat not found." });

    // A message becomes delivered when the recipient's device successfully loads the chat.
    await pool.query(
      `UPDATE chat_messages SET delivered_at=COALESCE(delivered_at,NOW())
       WHERE conversation_id=$1 AND sender_user_id<>$2 AND delivered_at IS NULL`,
      [req.params.id, req.user.id]
    );
    const { rows } = await pool.query(
      `SELECT id,body,created_at,sender_user_id,attachment_name,attachment_mime,attachment_size,
              delivered_at,read_at,edited_at
       FROM chat_messages WHERE conversation_id=$1 ORDER BY created_at ASC LIMIT 500`,
      [req.params.id]
    );
    res.json({ conversation: c[0], messages: rows.map(chatMessagePayload) });
  } catch (e) { console.error("Chat load:", e); res.status(500).json({ error: "Could not load messages." }); }
});

app.post("/api/chat/conversations/:id/messages", jwtUser, chatUpload.single("document"), async (req, res) => {
  const body = clean(req.body.body, 2000);
  const file = req.file;
  if (!body && !file) return res.status(400).json({ error: "Write a message or attach a document." });
  if (req.file === undefined && req.headers["content-type"]?.includes("multipart/form-data") && req.body.document) {
    return res.status(400).json({ error: "The selected document type is not supported." });
  }
  try {
    const { rows: c } = await pool.query(
      `SELECT id,customer_user_id,worker_user_id,listing_id FROM conversations
       WHERE id=$1 AND (customer_user_id=$2 OR worker_user_id=$2) LIMIT 1`,
      [req.params.id, req.user.id]
    );
    if (!c.length) return res.status(404).json({ error: "Chat not found." });
    const recipientId=String(c[0].customer_user_id)===String(req.user.id)?c[0].worker_user_id:c[0].customer_user_id;
    const { rows } = await pool.query(
      `INSERT INTO chat_messages(conversation_id,sender_user_id,body,attachment_name,attachment_mime,attachment_size,attachment_data)
       VALUES($1,$2,$3,$4,$5,$6,$7)
       RETURNING id,body,created_at,sender_user_id,attachment_name,attachment_mime,attachment_size,delivered_at,read_at,edited_at`,
      [req.params.id, req.user.id, body || '', file?.originalname || null, file?.mimetype || null, file?.size || null, file?.buffer || null]
    );
    notify(recipientId,'message','New SabiLinka message',`You received a new message from ${req.user.name || 'a SabiLinka user'}.`,{conversation_id:req.params.id,url:`/chat.html?conversation=${req.params.id}`});
    res.json(chatMessagePayload(rows[0]));
  } catch (e) { console.error("Chat send:", e); res.status(500).json({ error: "Could not send message." }); }
});

app.put("/api/chat/messages/:id", jwtUser, async (req,res)=>{
  const body=clean(req.body.body,2000);
  if(!body) return res.status(400).json({error:"Edited message cannot be empty."});
  try{
    const {rows}=await pool.query(
      `UPDATE chat_messages m SET body=$1,edited_at=NOW()
       FROM conversations c WHERE m.id=$2 AND m.conversation_id=c.id AND m.sender_user_id=$3
       AND (c.customer_user_id=$3 OR c.worker_user_id=$3)
       RETURNING m.id,m.body,m.created_at,m.sender_user_id,m.attachment_name,m.attachment_mime,m.attachment_size,m.delivered_at,m.read_at,m.edited_at`,
      [body,req.params.id,req.user.id]
    );
    if(!rows.length) return res.status(404).json({error:"Message not found or you cannot edit it."});
    res.json(chatMessagePayload(rows[0]));
  }catch(e){console.error("Chat edit:",e);res.status(500).json({error:"Could not edit message."});}
});

app.post("/api/chat/conversations/:id/read", jwtUser, async (req,res)=>{
  try{
    const {rowCount}=await pool.query(
      `UPDATE chat_messages m SET read_at=COALESCE(read_at,NOW()), delivered_at=COALESCE(delivered_at,NOW())
       FROM conversations c WHERE m.conversation_id=c.id AND c.id=$1 AND m.sender_user_id<>$2
       AND (c.customer_user_id=$2 OR c.worker_user_id=$2)`,
      [req.params.id,req.user.id]
    );
    if(!rowCount) return res.json({ok:true,updated:0});
    res.json({ok:true,updated:rowCount});
  }catch(e){console.error("Chat read:",e);res.status(500).json({error:"Could not update message status."});}
});

app.get("/api/chat/messages/:id/attachment", jwtUser, async (req,res)=>{
  try{
    const {rows}=await pool.query(
      `SELECT m.attachment_name,m.attachment_mime,m.attachment_size,m.attachment_data
       FROM chat_messages m JOIN conversations c ON c.id=m.conversation_id
       WHERE m.id=$1 AND m.attachment_data IS NOT NULL AND (c.customer_user_id=$2 OR c.worker_user_id=$2) LIMIT 1`,
      [req.params.id,req.user.id]
    );
    if(!rows.length) return res.status(404).json({error:"Attachment not found."});
    const f=rows[0];
    res.setHeader("Content-Type",f.attachment_mime||"application/octet-stream");
    res.setHeader("Content-Length",String(f.attachment_size||f.attachment_data.length));
    res.setHeader("Content-Disposition",`attachment; filename*=UTF-8''${encodeURIComponent(f.attachment_name||"document")}`);
    res.send(f.attachment_data);
  }catch(e){console.error("Attachment:",e);res.status(500).json({error:"Could not download document."});}
});


// Owner-only operational diagnostics. Never expose secrets or deployment internals to public visitors.
app.get("/api/admin/system-health", jwtAdmin, async (req, res) => {
  const started = Date.now();
  const checks = {};
  try {
    await pool.query("SELECT 1");
    checks.database = { ok: true, latency_ms: Date.now() - started };
  } catch (e) {
    checks.database = { ok: false, latency_ms: Date.now() - started, error: "Database connection failed." };
  }
  const envKeys = ["DATABASE_URL","JWT_SECRET","ADMIN_EMAIL","ADMIN_PASSWORD","BREVO_API_KEY","BREVO_FROM_EMAIL","SITE_URL","CONTACT_TO_EMAIL"];
  checks.configuration = Object.fromEntries(envKeys.map(key => [key, Boolean(process.env[key])]));
  checks.promo = { active: isLaunchPromoActive(), start: PROMO_START.toISOString(), end: PROMO_END.toISOString(), payment_disabled: true };
  checks.notifications = { web_push_configured: pushEnabled };
  checks.email = { brevo_configured: Boolean(BREVO_API_KEY && BREVO_FROM_EMAIL), contact_configured: Boolean(BREVO_API_KEY && BREVO_FROM_EMAIL && CONTACT_TO_EMAIL) };
  checks.runtime = { node: process.version, environment: process.env.NODE_ENV || "development", uptime_seconds: Math.round(process.uptime()), memory_mb: Math.round(process.memoryUsage().rss / 1024 / 1024) };
  const ok = checks.database.ok && checks.configuration.DATABASE_URL && checks.configuration.JWT_SECRET && checks.configuration.ADMIN_EMAIL && checks.configuration.ADMIN_PASSWORD && checks.configuration.SITE_URL;
  res.set("Cache-Control", "no-store");
  res.status(ok ? 200 : 503).json({ ok, checks, generated_at: new Date().toISOString() });
});

// Full private-admin monitoring endpoints. Admins can inspect platform activity without
// exposing passwords, OTPs, or other authentication secrets.
app.get("/api/admin/overview", jwtAdmin, async (req, res) => {
  try {
    const [users, listings, chats, messages, payments, referrals] = await Promise.all([
      pool.query("SELECT COUNT(*)::int total, COUNT(*) FILTER(WHERE role='customer')::int customers, COUNT(*) FILTER(WHERE role='worker')::int workers, COUNT(*) FILTER(WHERE email_verified=true)::int verified FROM users"),
      pool.query("SELECT COUNT(*)::int total, COUNT(*) FILTER(WHERE status='pending')::int pending, COUNT(*) FILTER(WHERE status='approved')::int approved, COUNT(*) FILTER(WHERE status='rejected')::int rejected, COUNT(*) FILTER(WHERE verified=true)::int verified FROM listings"),
      pool.query("SELECT COUNT(*)::int total FROM conversations"),
      pool.query("SELECT COUNT(*)::int total, COUNT(*) FILTER(WHERE created_at >= NOW()-INTERVAL '24 hours')::int today FROM chat_messages"),
      pool.query("SELECT COUNT(*)::int total, COALESCE(SUM(amount_kobo),0)::bigint amount_kobo, COUNT(*) FILTER(WHERE status='processed')::int processed FROM payment_intents"),
      pool.query("SELECT COALESCE(SUM(successful_referrals),0)::int successful, COALESCE(SUM(free_credits),0)::int credits FROM referral_codes")
    ]);
    res.json({users:users.rows[0],listings:listings.rows[0],chats:chats.rows[0],messages:messages.rows[0],payments:payments.rows[0],referrals:referrals.rows[0]});
  } catch(e){ console.error(e); res.status(500).json({error:"Could not load admin overview."}); }
});

app.get("/api/admin/users", jwtAdmin, async (req, res) => {
  try {
    const {rows}=await pool.query(`SELECT u.id,u.name,u.email,u.role,u.email_verified,u.created_at,
      (SELECT COUNT(*) FROM listings l WHERE l.owner_user_id=u.id)::int AS listings_count,
      (SELECT COUNT(*) FROM conversations c WHERE c.customer_user_id=u.id OR c.worker_user_id=u.id)::int AS chats_count,
      (SELECT COUNT(*) FROM chat_messages m WHERE m.sender_user_id=u.id)::int AS messages_sent
      FROM users u ORDER BY u.created_at DESC LIMIT 1000`);
    res.json(rows);
  } catch(e){res.status(500).json({error:"Could not load users."});}
});

app.get("/api/admin/chats", jwtAdmin, async (req, res) => {
  try {
    const {rows}=await pool.query(`SELECT c.id,c.created_at,c.service_address,c.latitude,c.longitude,
      cu.id AS customer_id,cu.name AS customer_name,cu.email AS customer_email,
      wu.id AS worker_id,wu.name AS worker_name,wu.email AS worker_email,
      l.id AS listing_id,l.name AS listing_name,l.category,l.city,
      (SELECT COUNT(*) FROM chat_messages m WHERE m.conversation_id=c.id)::int AS message_count,
      (SELECT MAX(m.created_at) FROM chat_messages m WHERE m.conversation_id=c.id) AS last_message_at
      FROM conversations c
      JOIN users cu ON cu.id=c.customer_user_id
      JOIN users wu ON wu.id=c.worker_user_id
      JOIN listings l ON l.id=c.listing_id
      ORDER BY COALESCE((SELECT MAX(m.created_at) FROM chat_messages m WHERE m.conversation_id=c.id),c.created_at) DESC
      LIMIT 1000`);
    res.json(rows);
  } catch(e){console.error(e);res.status(500).json({error:"Could not load all chats."});}
});

app.get("/api/admin/chats/:id", jwtAdmin, async (req,res)=>{
  try{
    const {rows:c}=await pool.query(`SELECT c.*,cu.name AS customer_name,cu.email AS customer_email,
      wu.name AS worker_name,wu.email AS worker_email,l.name AS listing_name,l.category,l.city
      FROM conversations c JOIN users cu ON cu.id=c.customer_user_id JOIN users wu ON wu.id=c.worker_user_id
      JOIN listings l ON l.id=c.listing_id WHERE c.id=$1`,[req.params.id]);
    if(!c.length)return res.status(404).json({error:"Chat not found."});
    const {rows:messages}=await pool.query(`SELECT m.id,m.body,m.created_at,m.sender_user_id,u.name AS sender_name,u.email AS sender_email
      FROM chat_messages m JOIN users u ON u.id=m.sender_user_id WHERE m.conversation_id=$1 ORDER BY m.created_at ASC LIMIT 2000`,[req.params.id]);
    res.json({conversation:c[0],messages});
  }catch(e){res.status(500).json({error:"Could not load chat messages."});}
});

app.get("/api/admin/payments", jwtAdmin, async (req,res)=>{
  try{
    const {rows}=await pool.query(`SELECT p.id,p.reference,p.email,p.owner_user_id,p.amount_kobo,p.currency,p.purpose,p.status,p.paystack_status,p.created_at,p.verified_at,u.name AS owner_name
      FROM payment_intents p LEFT JOIN users u ON u.id=p.owner_user_id ORDER BY p.created_at DESC LIMIT 1000`);
    res.json(rows);
  }catch(e){res.status(500).json({error:"Could not load payments."});}
});

app.get("/api/admin/activity", jwtAdmin, async (req,res)=>{
  try{
    const {rows}=await pool.query(`
      SELECT * FROM (
        SELECT 'message' AS type,m.created_at AS happened_at,u.name AS actor_name,u.email AS actor_email,
          'Sent a chat message to ' || CASE WHEN c.customer_user_id=m.sender_user_id THEN wu.name ELSE cu.name END AS description,
          c.id::text AS reference_id
        FROM chat_messages m JOIN users u ON u.id=m.sender_user_id JOIN conversations c ON c.id=m.conversation_id
        JOIN users cu ON cu.id=c.customer_user_id JOIN users wu ON wu.id=c.worker_user_id
        UNION ALL
        SELECT 'registration',u.created_at,u.name,u.email,'Registered as ' || COALESCE(u.role,'customer'),u.id::text FROM users u
        UNION ALL
        SELECT 'listing',l.created_at,COALESCE(u.name,l.name),COALESCE(u.email,l.email),'Created service listing: ' || l.name,l.id::text
        FROM listings l LEFT JOIN users u ON u.id=l.owner_user_id
        UNION ALL
        SELECT 'payment',p.created_at,COALESCE(u.name,p.email),p.email,'Payment ' || p.status || ' for ' || p.purpose,p.id::text
        FROM payment_intents p LEFT JOIN users u ON u.id=p.owner_user_id
      ) activity ORDER BY happened_at DESC LIMIT 500`);
    res.json(rows);
  }catch(e){res.status(500).json({error:"Could not load activity."});}
});

app.get("/api/referral/validate/:code", async (req, res) => {
  const code = clean(req.params.code, 30).toUpperCase();
  try {
    const { rows } = await pool.query(
      "SELECT code,owner_name,successful_referrals,free_credits FROM referral_codes WHERE code=$1 LIMIT 1", [code]
    );
    if (!rows.length) return res.status(404).json({ valid: false, error: "Referral code not found." });
    res.json({ valid: true, ...rows[0] });
  } catch { res.status(500).json({ valid: false, error: "Could not validate referral code." }); }
});

app.get("/api/referrals/:code", async (req, res) => {
  const code = clean(req.params.code, 30).toUpperCase();
  try {
    const { rows } = await pool.query(
      "SELECT code,owner_name,successful_referrals,free_credits,created_at FROM referral_codes WHERE code=$1 LIMIT 1", [code]
    );
    if (!rows.length) return res.status(404).json({ error: "Referral code not found." });
    res.json(rows[0]);
  } catch { res.status(500).json({ error: "Could not load referral information." }); }
});


// Start a live tracking session for an approved worker listing.
// Customer explicitly opts into sharing; browser GPS permission is requested by tracking.html.
app.post("/api/tracking/start", jwtUser, async (req,res)=>{
  try{
    const listingId=String(req.body.listing_id||"").trim();
    if(!listingId) return res.status(400).json({error:"A worker listing is required."});
    const {rows}=await pool.query(
      `SELECT l.id,l.owner_user_id,u.role
       FROM listings l LEFT JOIN users u ON u.id=l.owner_user_id
       WHERE l.id=$1 AND l.status='approved' AND l.payment_status IN ('paid','free_referral','free_launch') LIMIT 1`,[listingId]);
    const listing=rows[0];
    if(!listing || listing.role!=="worker" || !listing.owner_user_id) return res.status(404).json({error:"Worker listing not found."});
    if(listing.owner_user_id===req.user.id) return res.status(400).json({error:"A worker cannot start a customer tracking session for their own listing."});
    const q=await pool.query(
      `INSERT INTO tracking_sessions(listing_id,customer_user_id,worker_user_id,customer_sharing,status)
       VALUES($1,$2,$3,$4,'requested')
       ON CONFLICT(listing_id,customer_user_id,worker_user_id)
       DO UPDATE SET status='requested', ended_at=NULL, customer_sharing=EXCLUDED.customer_sharing, worker_sharing=false
       RETURNING *`,
      [listingId,req.user.id,listing.owner_user_id,req.body.share_location===true]);
    const session=q.rows[0];
    notify(listing.owner_user_id,'tracking','Location access requested',`${req.user.name||'A customer'} is asking to share live location for ${listing.name||'your service'}. Open the request to accept it.`,{tracking_id:session.id,url:`/tracking.html?id=${session.id}`});
    res.json({session:trackingPayload(session),tracking_id:session.id});
  }catch(e){console.error(e);res.status(500).json({error:"Could not start live tracking."})}
});


app.get("/api/tracking/requests", jwtUser, async(req,res)=>{
  try{
    const q=await pool.query(
      `SELECT ts.id,ts.status,ts.created_at,ts.customer_sharing,
              l.id AS listing_id,l.name AS listing_name,l.category,l.city,l.state,
              u.name AS customer_name
       FROM tracking_sessions ts
       JOIN listings l ON l.id=ts.listing_id
       JOIN users u ON u.id=ts.customer_user_id
       WHERE ts.worker_user_id=$1 AND ts.status IN ('requested','active')
       ORDER BY ts.created_at DESC LIMIT 50`,[req.user.id]);
    res.json(q.rows);
  }catch(e){res.status(500).json({error:"Could not load tracking requests."})}
});
app.post("/api/tracking/:id/accept", jwtUser, async(req,res)=>{
  try{
    const q=await pool.query(`SELECT * FROM tracking_sessions WHERE id=$1 LIMIT 1`,[req.params.id]);
    const row=q.rows[0];
    if(!row || row.worker_user_id!==req.user.id) return res.status(403).json({error:"You are not the assigned worker."});
    if(row.status==="ended") return res.status(400).json({error:"This tracking session has ended."});
    const updated=await pool.query(`UPDATE tracking_sessions SET status='active' WHERE id=$1 RETURNING *`,[row.id]);
    const payload=trackingPayload(updated.rows[0]);
    publishTracking(row.id,payload);
    notify(row.customer_user_id,'tracking','Location request accepted','The professional accepted your live-location request. You can now share your location during the service.',{tracking_id:row.id,url:`/tracking.html?id=${row.id}`});
    res.json({session:payload,tracking_id:row.id});
  }catch(e){res.status(500).json({error:"Could not accept the tracking request."})}
});

app.get("/api/tracking/:id", jwtUser, async(req,res)=>{
  try{
    const q=await pool.query(`SELECT * FROM tracking_sessions WHERE id=$1 LIMIT 1`,[req.params.id]);
    const row=q.rows[0];
    if(!row) return res.status(404).json({error:"Tracking session not found."});
    if(row.customer_user_id!==req.user.id && row.worker_user_id!==req.user.id) return res.status(403).json({error:"You are not part of this tracking session."});
    res.json({session:trackingPayload(row),viewer_role:row.customer_user_id===req.user.id?"customer":"worker"});
  }catch(e){res.status(500).json({error:"Could not load tracking session."})}
});

app.patch("/api/tracking/:id/sharing", jwtUser, async(req,res)=>{
  try{
    const q=await pool.query(`SELECT * FROM tracking_sessions WHERE id=$1 LIMIT 1`,[req.params.id]);
    const row=q.rows[0];
    if(!row) return res.status(404).json({error:"Tracking session not found."});
    const isCustomer=row.customer_user_id===req.user.id, isWorker=row.worker_user_id===req.user.id;
    if(!isCustomer && !isWorker) return res.status(403).json({error:"You are not part of this tracking session."});
    const sharing=req.body.share===true;
    const field=isCustomer?"customer_sharing":"worker_sharing";
    const updated=await pool.query(`UPDATE tracking_sessions SET ${field}=$1 WHERE id=$2 RETURNING *`,[sharing,row.id]);
    const payload=trackingPayload(updated.rows[0]);
    publishTracking(row.id,payload);
    res.json({session:payload});
  }catch(e){console.error(e);res.status(500).json({error:"Could not update location sharing."})}
});

app.post("/api/tracking/:id/location", jwtUser, async(req,res)=>{
  try{
    const lat=Number(req.body.latitude), lng=Number(req.body.longitude);
    if(!Number.isFinite(lat)||lat<-90||lat>90||!Number.isFinite(lng)||lng<-180||lng>180) return res.status(400).json({error:"Invalid GPS coordinates."});
    const q=await pool.query(`SELECT * FROM tracking_sessions WHERE id=$1 AND status='active' LIMIT 1`,[req.params.id]);
    const row=q.rows[0];
    if(!row) return res.status(404).json({error:"Active tracking session not found."});
    const isCustomer=row.customer_user_id===req.user.id, isWorker=row.worker_user_id===req.user.id;
    if(!isCustomer && !isWorker) return res.status(403).json({error:"You are not part of this tracking session."});
    const shareField=isCustomer?"customer_sharing":"worker_sharing";
    if(!row[shareField]) return res.status(403).json({error:"Location sharing is disabled. Enable sharing first."});
    const latField=isCustomer?"customer_latitude":"worker_latitude";
    const lngField=isCustomer?"customer_longitude":"worker_longitude";
    const timeField=isCustomer?"last_customer_at":"last_worker_at";
    const updated=await pool.query(`UPDATE tracking_sessions SET ${latField}=$1,${lngField}=$2,${timeField}=NOW() WHERE id=$3 RETURNING *`,[lat,lng,row.id]);
    const payload=trackingPayload(updated.rows[0]);
    publishTracking(row.id,payload);
    res.json({session:payload});
  }catch(e){console.error(e);res.status(500).json({error:"Could not update your location."})}
});

app.get("/api/tracking/:id/events", jwtUser, async(req,res)=>{
  try{
    const q=await pool.query(`SELECT * FROM tracking_sessions WHERE id=$1 LIMIT 1`,[req.params.id]);
    const row=q.rows[0];
    if(!row) return res.status(404).end();
    if(row.customer_user_id!==req.user.id && row.worker_user_id!==req.user.id) return res.status(403).end();
    res.writeHead(200,{"Content-Type":"text/event-stream","Cache-Control":"no-cache, no-transform","Connection":"keep-alive","X-Accel-Buffering":"no"});
    res.write(`event: location\ndata: ${JSON.stringify(trackingPayload(row))}\n\n`);
    if(!trackingSubscribers.has(row.id)) trackingSubscribers.set(row.id,new Set());
    trackingSubscribers.get(row.id).add(res);
    const heartbeat=setInterval(()=>{try{res.write(": heartbeat\n\n")}catch{}},15000);
    req.on("close",()=>{clearInterval(heartbeat);const set=trackingSubscribers.get(row.id);if(set){set.delete(res);if(!set.size)trackingSubscribers.delete(row.id)}})
  }catch(e){if(!res.headersSent)res.status(500).end()}
});

app.post("/api/tracking/:id/end", jwtUser, async(req,res)=>{
  try{
    const q=await pool.query(`SELECT * FROM tracking_sessions WHERE id=$1 LIMIT 1`,[req.params.id]);
    const row=q.rows[0];
    if(!row || (row.customer_user_id!==req.user.id && row.worker_user_id!==req.user.id)) return res.status(403).json({error:"You are not part of this tracking session."});
    const updated=await pool.query(`UPDATE tracking_sessions SET status='ended',customer_sharing=false,worker_sharing=false,ended_at=NOW() WHERE id=$1 RETURNING *`,[row.id]);
    publishTracking(row.id,trackingPayload(updated.rows[0]));
    res.json({session:trackingPayload(updated.rows[0])});
  }catch(e){res.status(500).json({error:"Could not end tracking."})}
});


// Reviews
app.get('/api/listings/:id/reviews', async (req,res)=>{
  try { const {rows}=await pool.query(`SELECT r.id,r.rating,r.body,r.photos,r.created_at,u.name FROM reviews r JOIN users u ON u.id=r.reviewer_user_id WHERE r.listing_id=$1 ORDER BY r.created_at DESC LIMIT 100`,[req.params.id]); res.json(rows); }
  catch(e){res.status(500).json({error:'Could not load reviews.'});}
});
app.post('/api/listings/:id/reviews',jwtUser,async(req,res)=>{
  try{
    const rating=Number(req.body.rating), body=clean(req.body.body,1000);
    const bookingId=clean(req.body.booking_id,80);
    if(!Number.isInteger(rating)||rating<1||rating>5) return res.status(400).json({error:'Rating must be 1 to 5.'});
    if(!bookingId) return res.status(400).json({error:'A completed booking is required before leaving a review.'});
    // A review is earned from a completed job. The listing may expire after
    // the job, so expiry must not prevent the customer from reviewing it.
    const b=await pool.query(`SELECT b.id,b.listing_id,b.customer_user_id,b.status,l.status AS listing_status
      FROM bookings b JOIN listings l ON l.id=b.listing_id
      WHERE b.id=$1 AND b.listing_id=$2 AND b.customer_user_id=$3 LIMIT 1`,[bookingId,req.params.id,req.user.id]);
    if(!b.rowCount) return res.status(404).json({error:'That booking was not found for your account.'});
    if(b.rows[0].status!=='completed') return res.status(400).json({error:'You can rate this professional after the booking is marked completed.'});
    if(b.rows[0].listing_status!=='approved') return res.status(400).json({error:'This listing is no longer available for reviews.'});
    const r=await pool.query(`INSERT INTO reviews(listing_id,reviewer_user_id,booking_id,rating,body) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING *`,[req.params.id,req.user.id,bookingId,rating,body]);
    if(!r.rowCount)return res.status(409).json({error:'You have already reviewed this completed booking.'});
    await refreshListingReputation(req.params.id);
    res.status(201).json({review:r.rows[0]});
  }catch(e){console.error('Save review:',e);res.status(500).json({error:'Could not save review right now. Please try again.'});}
});
// Favourites
app.get('/api/favourites',jwtUser,async(req,res)=>{try{const {rows}=await pool.query(`SELECT l.* FROM favourites f JOIN listings l ON l.id=f.listing_id WHERE f.user_id=$1 ORDER BY f.created_at DESC`,[req.user.id]);res.json(rows)}catch(e){res.status(500).json({error:'Could not load favourites.'})}});
app.post('/api/favourites/:listingId',jwtUser,async(req,res)=>{try{await pool.query(`INSERT INTO favourites(user_id,listing_id) VALUES($1,$2) ON CONFLICT DO NOTHING`,[req.user.id,req.params.listingId]);res.json({saved:true})}catch(e){res.status(500).json({error:'Could not save favourite.'})}});
app.delete('/api/favourites/:listingId',jwtUser,async(req,res)=>{try{await pool.query(`DELETE FROM favourites WHERE user_id=$1 AND listing_id=$2`,[req.user.id,req.params.listingId]);res.json({saved:false})}catch(e){res.status(500).json({error:'Could not remove favourite.'})}});
// Service requests and quotes
app.post('/api/service-requests',jwtUser,async(req,res)=>{try{
  const category=clean(req.body.category,80),city=clean(req.body.city,80),description=clean(req.body.description,2000);
  if(!category||!city||!description)return res.status(400).json({error:'Category, city and description are required.'});
  let budget=null;
  if(req.body.budget_kobo!==undefined&&req.body.budget_kobo!=='') budget=Number(req.body.budget_kobo);
  else if(req.body.budget_naira!==undefined&&req.body.budget_naira!=='') budget=Math.round(Number(req.body.budget_naira)*100);
  if(budget!==null&&(!Number.isFinite(budget)||budget<0||budget>1000000000))return res.status(400).json({error:'Enter a valid budget.'});
  const preferred=req.body.preferred_at?new Date(req.body.preferred_at):null;
  if(preferred && Number.isNaN(preferred.getTime())) return res.status(400).json({error:'Choose a valid preferred date and time.'});
  const r=await pool.query(`INSERT INTO service_requests(customer_user_id,category,city,state,description,budget_kobo,latitude,longitude,service_address,preferred_at,urgent) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,[req.user.id,category,city,clean(req.body.state,80),description,budget,Number(req.body.latitude)||null,Number(req.body.longitude)||null,clean(req.body.service_address,500),preferred?preferred.toISOString():null,Boolean(req.body.urgent)]);
  const workers=await pool.query(`SELECT id FROM users WHERE role='worker' AND email_verified=true LIMIT 200`);
  for(const w of workers.rows){ notify(w.id,'service_request','New service request',`${req.user.name||'A customer'} posted a ${category} request in ${city}.`,{request_id:r.rows[0].id,url:`/worker-requests.html?request=${r.rows[0].id}`}); }
  res.status(201).json({request:r.rows[0]})
}catch(e){console.error('Create service request:',e);res.status(500).json({error:'Could not create service request.'})}});
app.get('/api/service-requests',jwtUser,async(req,res)=>{try{const {rows}=await pool.query(`SELECT sr.*, (SELECT COUNT(*) FROM quotes q WHERE q.request_id=sr.id)::int AS quote_count FROM service_requests sr WHERE sr.customer_user_id=$1 ORDER BY sr.created_at DESC`,[req.user.id]);res.json(rows)}catch(e){res.status(500).json({error:'Could not load service requests.'})}});
app.get('/api/service-requests/open',jwtUser,async(req,res)=>{try{
  if(req.user.role!=='worker') return res.status(403).json({error:'Only professional accounts can view open service requests.'});
  const {rows}=await pool.query(`SELECT sr.*,u.name AS customer_name,(SELECT COUNT(*) FROM quotes q WHERE q.request_id=sr.id)::int AS quote_count,
    EXISTS(SELECT 1 FROM quotes q2 WHERE q2.request_id=sr.id AND q2.worker_user_id=$1) AS already_quoted
    FROM service_requests sr JOIN users u ON u.id=sr.customer_user_id
    WHERE sr.status='open' AND sr.customer_user_id<>$1 ORDER BY sr.created_at DESC LIMIT 100`,[req.user.id]);
  res.json(rows)
}catch(e){console.error('Open service requests:',e);res.status(500).json({error:'Could not load open service requests.'})}});
app.get('/api/service-requests/:id',jwtUser,async(req,res)=>{try{
  const q=await pool.query(`SELECT sr.*,u.name AS customer_name,u.email AS customer_email FROM service_requests sr JOIN users u ON u.id=sr.customer_user_id WHERE sr.id=$1`,[req.params.id]);
  if(!q.rowCount)return res.status(404).json({error:'Service request not found.'});
  const row=q.rows[0];
  if(String(row.customer_user_id)!==String(req.user.id)&&req.user.role!=='worker')return res.status(403).json({error:'You are not allowed to view this request.'});
  res.json(row)
}catch(e){res.status(500).json({error:'Could not load service request.'})}});
app.post('/api/service-requests/:id/quotes',jwtUser,async(req,res)=>{try{
  if(req.user.role!=='worker')return res.status(403).json({error:'Only professional accounts can send quotes.'});
  const amount=Number(req.body.amount_kobo);if(!Number.isInteger(amount)||amount<100)return res.status(400).json({error:'Enter a valid quote.'});
  const request=await pool.query(`SELECT id,customer_user_id,status FROM service_requests WHERE id=$1 LIMIT 1`,[req.params.id]);
  if(!request.rowCount||request.rows[0].status!=='open')return res.status(404).json({error:'Request is unavailable.'});
  if(String(request.rows[0].customer_user_id)===String(req.user.id))return res.status(400).json({error:'You cannot quote your own request.'});
  const candidateListing=await pool.query(`SELECT id FROM listings WHERE owner_user_id=$1 AND status='approved' AND payment_status IN ('paid','free_referral','free_launch') AND (listing_expires_at IS NULL OR listing_expires_at>NOW()) ORDER BY CASE WHEN LOWER(category)=LOWER((SELECT category FROM service_requests WHERE id=$2)) THEN 0 ELSE 1 END,created_at DESC LIMIT 1`,[req.user.id,req.params.id]);
  const listingId=candidateListing.rowCount?candidateListing.rows[0].id:null;
  const q=await pool.query(`INSERT INTO quotes(request_id,worker_user_id,listing_id,amount_kobo,message) VALUES($1,$2,$3,$4,$5) RETURNING *`,[req.params.id,req.user.id,listingId,amount,clean(req.body.message,1000)]);
  notify(request.rows[0].customer_user_id,'quote','New service quote','A professional sent you a quote.',{request_id:req.params.id,url:`/service-request-details.html?id=${req.params.id}`});
  res.status(201).json({quote:q.rows[0]})
}catch(e){console.error('Send quote:',e);res.status(500).json({error:'Could not send quote.'})}});
app.get('/api/service-requests/:id/quotes',jwtUser,async(req,res)=>{try{
  const owner=await pool.query('SELECT customer_user_id FROM service_requests WHERE id=$1 LIMIT 1',[req.params.id]);
  if(!owner.rowCount)return res.status(404).json({error:'Service request not found.'});
  const isOwner=String(owner.rows[0].customer_user_id)===String(req.user.id);
  if(!isOwner&&req.user.role!=='worker')return res.status(403).json({error:'You are not allowed to view these quotes.'});
  const {rows}=await pool.query(`SELECT q.*,u.name,u.email,l.name AS listing_name,l.id AS listing_id FROM quotes q JOIN users u ON u.id=q.worker_user_id LEFT JOIN listings l ON l.id=q.listing_id WHERE q.request_id=$1 ORDER BY q.created_at DESC`,[req.params.id]);res.json(rows)
}catch(e){res.status(500).json({error:'Could not load quotes.'})}});
app.patch('/api/service-requests/:requestId/quotes/:quoteId/accept',jwtUser,async(req,res)=>{try{
  const q=await pool.query(`SELECT q.*,sr.customer_user_id,sr.category,sr.city,sr.state,sr.description,sr.budget_kobo,sr.status AS request_status
    FROM quotes q JOIN service_requests sr ON sr.id=q.request_id WHERE q.id=$1 AND q.request_id=$2 LIMIT 1`,[req.params.quoteId,req.params.requestId]);
  if(!q.rowCount)return res.status(404).json({error:'Quote not found.'});
  const row=q.rows[0];
  if(String(row.customer_user_id)!==String(req.user.id))return res.status(403).json({error:'Only the customer can accept a quote.'});
  if(row.request_status!=='open'||row.status!=='pending')return res.status(400).json({error:'This quote is no longer available.'});
  const client=await pool.connect();
  let booking;
  try{
    await client.query('BEGIN');
    await client.query(`UPDATE quotes SET status=CASE WHEN id=$1 THEN 'accepted' ELSE 'rejected' END WHERE request_id=$2`,[req.params.quoteId,req.params.requestId]);
    await client.query(`UPDATE service_requests SET status='matched' WHERE id=$1`,[req.params.requestId]);
    const b=await client.query(`INSERT INTO bookings(listing_id,customer_user_id,worker_user_id,scheduled_at,service_address,latitude,longitude,notes,agreed_amount_kobo,service_request_id,quote_id)
      VALUES($10,$1,$2,NULL,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,[
      req.user.id,row.worker_user_id,`${row.city}${row.state?', '+row.state:''}`,null,null,null,row.amount_kobo,req.params.requestId,req.params.quoteId,row.listing_id]);
    booking=b.rows[0];
    await client.query('COMMIT');
  }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
  notify(row.worker_user_id,'quote','Quote accepted',`${req.user.name||'A customer'} accepted your quote. A booking has been created for this request.`,{request_id:req.params.requestId,booking_id:booking.id,url:'/bookings.html'});
  res.json({accepted:true,quote_id:req.params.quoteId,booking});
}catch(e){console.error('Accept quote:',e);res.status(500).json({error:'Could not accept this quote and create the booking.'})}});
// Bookings
app.post('/api/bookings',jwtUser,async(req,res)=>{try{
  const listing=await pool.query(`SELECT l.*,COALESCE(own.id,byemail.id) AS worker_id,COALESCE(own.name,byemail.name) AS worker_name
    FROM listings l
    LEFT JOIN users own ON own.id=l.owner_user_id
    LEFT JOIN users byemail ON LOWER(byemail.email)=LOWER(l.email)
    WHERE l.id=$1 AND l.status='approved'
      AND l.payment_status IN ('paid','free_referral','free_launch')
      AND (l.listing_expires_at IS NULL OR l.listing_expires_at>NOW())`,[req.body.listing_id]);
  if(!listing.rowCount)return res.status(404).json({error:'Service provider not available.'});
  const l=listing.rows[0];
  if(!l.worker_id)return res.status(400).json({error:'This listing is not connected to a service provider account yet.'});
  if(!l.owner_user_id) await pool.query('UPDATE listings SET owner_user_id=$1 WHERE id=$2',[l.worker_id,l.id]);
  if(String(l.worker_id)===String(req.user.id))return res.status(400).json({error:'You cannot book your own listing.'});
  const address=clean(req.body.service_address,500);
  if(!address)return res.status(400).json({error:'Full service address is required.'});
  const scheduled=req.body.scheduled_at?new Date(req.body.scheduled_at):null;
  if(!scheduled || Number.isNaN(scheduled.getTime()) || scheduled.getTime()<=Date.now())return res.status(400).json({error:'Choose a valid future service date and time.'});
  const notes=clean(req.body.notes,1500);
  const amount=Number(req.body.agreed_amount_kobo);
  const b=await pool.query(`INSERT INTO bookings(listing_id,customer_user_id,worker_user_id,scheduled_at,service_address,latitude,longitude,notes,agreed_amount_kobo) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,[l.id,req.user.id,l.worker_id,scheduled.toISOString(),address,Number(req.body.latitude)||null,Number(req.body.longitude)||null,notes,Number.isInteger(amount)&&amount>0?amount:null]);
  const when=scheduled.toLocaleString('en-NG',{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Lagos'});
  await pool.query(`INSERT INTO analytics_events(listing_id,user_id,event_type,metadata) VALUES($1,$2,'booking', $3)`,[l.id,req.user.id,JSON.stringify({booking_id:b.rows[0].id})]).catch(()=>{});
  notify(l.worker_id,'booking','New booking request',`${req.user.name||'A customer'} booked ${l.name||'your service'} for ${when}.`,{booking_id:b.rows[0].id,url:`/bookings.html`});
  res.status(201).json({booking:b.rows[0]});
}catch(e){console.error(e);res.status(500).json({error:'Could not create booking.'})}});
app.get('/api/bookings',jwtUser,async(req,res)=>{try{const {rows}=await pool.query(`SELECT b.*,COALESCE(l.name,'Service request booking') AS listing_name,COALESCE(l.category,sr.category,'Service') AS category,cu.name AS customer_name,wu.name AS worker_name FROM bookings b LEFT JOIN listings l ON l.id=b.listing_id LEFT JOIN service_requests sr ON sr.id=b.service_request_id LEFT JOIN users cu ON cu.id=b.customer_user_id LEFT JOIN users wu ON wu.id=b.worker_user_id WHERE b.customer_user_id=$1 OR b.worker_user_id=$1 ORDER BY b.created_at DESC LIMIT 100`,[req.user.id]);res.json(rows)}catch(e){res.status(500).json({error:'Could not load bookings.'})}});
app.patch('/api/bookings/:id/details',jwtUser,async(req,res)=>{try{
  const address=clean(req.body.service_address,500), scheduled=req.body.scheduled_at?new Date(req.body.scheduled_at):null;
  if(!address)return res.status(400).json({error:'Full service address is required.'});
  if(!scheduled||Number.isNaN(scheduled.getTime())||scheduled.getTime()<=Date.now())return res.status(400).json({error:'Choose a valid future service date and time.'});
  const q=await pool.query(`UPDATE bookings SET service_address=$1,scheduled_at=$2 WHERE id=$3 AND customer_user_id=$4 AND status='requested' RETURNING *`,[address,scheduled.toISOString(),req.params.id,req.user.id]);
  if(!q.rowCount)return res.status(404).json({error:'This booking cannot be updated.'});
  const b=q.rows[0];if(b.worker_user_id)notify(b.worker_user_id,'booking','Booking details updated','The customer added the service address and scheduled time.',{booking_id:b.id,url:'/bookings.html'});
  res.json({booking:b});
}catch(e){console.error('Booking details:',e);res.status(500).json({error:'Could not update booking details.'})}});
app.patch('/api/bookings/:id/status',jwtUser,async(req,res)=>{try{
  const status=clean(req.body.status,30);if(!['accepted','rejected','completed','cancelled'].includes(status))return res.status(400).json({error:'Invalid booking status.'});
  const current=await pool.query('SELECT * FROM bookings WHERE id=$1 LIMIT 1',[req.params.id]);if(!current.rowCount)return res.status(404).json({error:'Booking not found.'});
  const b0=current.rows[0],isWorker=String(b0.worker_user_id)===String(req.user.id),isCustomer=String(b0.customer_user_id)===String(req.user.id);
  if(!isWorker&&!isCustomer)return res.status(403).json({error:'You are not part of this booking.'});
  if(['accepted','rejected','completed'].includes(status)&&!isWorker)return res.status(403).json({error:'Only the professional can accept, reject or complete a booking.'});
  if(status==='accepted'&&b0.status!=='requested')return res.status(400).json({error:'Only requested bookings can be accepted.'});
  if(status==='rejected'&&b0.status!=='requested')return res.status(400).json({error:'Only requested bookings can be rejected.'});
  if(status==='completed'&&b0.status!=='accepted')return res.status(400).json({error:'Only accepted bookings can be completed.'});
  if(status==='cancelled'&&['completed','rejected','cancelled'].includes(b0.status))return res.status(400).json({error:'This booking cannot be cancelled now.'});
  const q=await pool.query(`UPDATE bookings SET status=$1,completed_at=CASE WHEN $1='completed' THEN NOW() ELSE completed_at END WHERE id=$2 RETURNING *`,[status,req.params.id]);
  if(status==='completed' && b0.worker_user_id){ await pool.query(`UPDATE listings SET completed_jobs=completed_jobs+1 WHERE owner_user_id=$1 OR LOWER(email)=(SELECT LOWER(email) FROM users WHERE id=$1)`,[b0.worker_user_id]); }
  if(['accepted','rejected'].includes(status) && b0.worker_user_id){ await pool.query(`UPDATE listings SET response_rate=CASE WHEN (SELECT COUNT(*) FROM bookings WHERE worker_user_id=$1 AND status IN ('accepted','rejected'))=0 THEN 0 ELSE ROUND(100.0*(SELECT COUNT(*) FROM bookings WHERE worker_user_id=$1 AND status='accepted')/(SELECT COUNT(*) FROM bookings WHERE worker_user_id=$1 AND status IN ('accepted','rejected'))) END WHERE owner_user_id=$1 OR LOWER(email)=(SELECT LOWER(email) FROM users WHERE id=$1)`,[b0.worker_user_id]); }
  if (b0.listing_id) await refreshListingReputation(b0.listing_id).catch(e=>console.error('Reputation refresh:',e.message));
  const b=q.rows[0],target=String(req.user.id)===String(b.customer_user_id)?b.worker_user_id:b.customer_user_id;
  if(target)notify(target,'booking','Booking updated',`Your booking is now ${status}.`,{booking_id:b.id,url:'/bookings.html'});
  res.json({booking:b})
}catch(e){console.error('Booking status:',e);res.status(500).json({error:'Could not update booking.'})}});
// Job payments: separate from the free business-listing launch promotion.
app.get('/api/payments/status',(req,res)=>res.json({configured:Boolean(PAYSTACK_SECRET_KEY)}));
app.post('/api/bookings/:id/payment/initialize',jwtUser,paymentLimiter,async(req,res)=>{try{
  if(!PAYSTACK_SECRET_KEY)return res.status(503).json({error:'SabiLinka job payments are not configured yet. Add PAYSTACK_SECRET_KEY on the server.'});
  const q=await pool.query(`SELECT b.*,u.email AS customer_email FROM bookings b JOIN users u ON u.id=b.customer_user_id WHERE b.id=$1 AND b.customer_user_id=$2 LIMIT 1`,[req.params.id,req.user.id]);
  if(!q.rowCount)return res.status(404).json({error:'Booking not found.'});
  const b=q.rows[0]; if(b.status!=='accepted')return res.status(400).json({error:'The professional must accept the booking before payment.'});
  const amount=Number(b.agreed_amount_kobo); if(!Number.isInteger(amount)||amount<100)return res.status(400).json({error:'This booking does not have a valid agreed price yet.'});
  if(b.payment_status==='paid')return res.json({paid:true,message:'This booking has already been paid.'});
  const reference=`SLJOB-${Date.now()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const payload={email:b.customer_email||req.user.email,amount,reference,callback_url:`${SITE_URL||''}/payment/booking-callback`,metadata:{booking_id:b.id,listing_id:b.listing_id||null,customer_user_id:req.user.id}};
  const response=await fetch('https://api.paystack.co/transaction/initialize',{method:'POST',headers:{Authorization:`Bearer ${PAYSTACK_SECRET_KEY}`,'Content-Type':'application/json'},body:JSON.stringify(payload)});
  const data=await response.json().catch(()=>({})); if(!response.ok||!data.status||!data.data?.authorization_url)throw new Error(data.message||'Paystack could not initialize this payment.');
  await pool.query(`INSERT INTO payment_intents(reference,email,owner_user_id,amount_kobo,purpose,metadata,status) VALUES($1,$2,$3,$4,'job_payment',$5,'initialized')`,[reference,payload.email,req.user.id,amount,JSON.stringify({booking_id:b.id})]);
  await pool.query(`UPDATE bookings SET payment_reference=$1,payment_status='pending' WHERE id=$2`,[reference,b.id]);
  res.json({authorization_url:data.data.authorization_url,reference});
}catch(e){console.error('Booking payment initialize:',e);res.status(500).json({error:e.message||'Could not initialize payment.'})}});
app.get('/payment/booking-callback',async(req,res)=>{try{
  const reference=clean(req.query.reference,120); if(!reference)return res.redirect('/bookings.html?payment=missing');
  if(!PAYSTACK_SECRET_KEY)return res.redirect('/bookings.html?payment=not-configured');
  const response=await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,{headers:{Authorization:`Bearer ${PAYSTACK_SECRET_KEY}`}}); const data=await response.json().catch(()=>({}));
  if(!response.ok||!data.status||data.data?.status!=='success')return res.redirect('/bookings.html?payment=failed');
  const intent=await pool.query('SELECT * FROM payment_intents WHERE reference=$1 LIMIT 1',[reference]); if(!intent.rowCount)return res.redirect('/bookings.html?payment=failed');
  const bookingId=intent.rows[0].metadata?.booking_id; if(!bookingId)return res.redirect('/bookings.html?payment=failed');
  await pool.query(`UPDATE payment_intents SET status='processed',paystack_status=$1,verified_at=NOW() WHERE reference=$2`,[data.data.status,reference]);
  await pool.query(`UPDATE bookings SET payment_status='paid' WHERE id=$1 AND payment_reference=$2`,[bookingId,reference]);
  const b=await pool.query('SELECT worker_user_id FROM bookings WHERE id=$1 LIMIT 1',[bookingId]); if(b.rowCount&&b.rows[0].worker_user_id)notify(b.rows[0].worker_user_id,'payment','Booking payment received','The customer payment for your accepted booking has been confirmed.',{booking_id:bookingId,url:'/bookings.html'});
  res.redirect('/bookings.html?payment=success');
}catch(e){console.error('Booking payment callback:',e);res.redirect('/bookings.html?payment=failed')}});
// Booking dispute protection
app.post('/api/bookings/:id/disputes',jwtUser,async(req,res)=>{try{
  const b=await pool.query('SELECT id,customer_user_id,worker_user_id,status FROM bookings WHERE id=$1 LIMIT 1',[req.params.id]);
  if(!b.rowCount)return res.status(404).json({error:'Booking not found.'});
  const row=b.rows[0]; if(String(row.customer_user_id)!==String(req.user.id)&&String(row.worker_user_id)!==String(req.user.id))return res.status(403).json({error:'You are not part of this booking.'});
  if(['rejected','cancelled'].includes(row.status))return res.status(400).json({error:'A rejected or cancelled booking cannot be disputed.'});
  const reason=clean(req.body.reason,120),details=clean(req.body.details,1500); if(!reason)return res.status(400).json({error:'Choose a dispute reason.'});
  const existing=await pool.query("SELECT id FROM booking_disputes WHERE booking_id=$1 AND opened_by=$2 AND status='open' LIMIT 1",[req.params.id,req.user.id]); if(existing.rowCount)return res.status(409).json({error:'You already have an open dispute for this booking.'});
  const d=await pool.query(`INSERT INTO booking_disputes(booking_id,opened_by,reason,details) VALUES($1,$2,$3,$4) RETURNING *`,[req.params.id,req.user.id,reason,details]);
  const other=String(row.customer_user_id)===String(req.user.id)?row.worker_user_id:row.customer_user_id; if(other)notify(other,'dispute','Booking dispute opened','A dispute was opened for a SabiLinka booking. Please review the booking and respond through support.',{booking_id:req.params.id,url:'/contact.html'});
  res.status(201).json({dispute:d.rows[0]});
}catch(e){console.error('Booking dispute:',e);res.status(500).json({error:'Could not open the dispute.'})}});
app.get('/api/bookings/:id/disputes',jwtUser,async(req,res)=>{try{const b=await pool.query('SELECT customer_user_id,worker_user_id FROM bookings WHERE id=$1 LIMIT 1',[req.params.id]);if(!b.rowCount)return res.status(404).json({error:'Booking not found.'});if(String(b.rows[0].customer_user_id)!==String(req.user.id)&&String(b.rows[0].worker_user_id)!==String(req.user.id))return res.status(403).json({error:'Not allowed.'});const {rows}=await pool.query(`SELECT d.*,u.name AS opened_by_name FROM booking_disputes d JOIN users u ON u.id=d.opened_by WHERE d.booking_id=$1 ORDER BY d.created_at DESC`,[req.params.id]);res.json(rows)}catch(e){res.status(500).json({error:'Could not load disputes.'})}});
// Notifications
app.get('/api/notifications',jwtUser,async(req,res)=>{try{const {rows}=await pool.query(`SELECT * FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100`,[req.user.id]);res.json(rows)}catch(e){res.status(500).json({error:'Could not load notifications.'})}});
app.patch('/api/notifications/:id/read',jwtUser,async(req,res)=>{try{const q=await pool.query(`UPDATE notifications SET read_at=NOW() WHERE id=$1 AND user_id=$2 RETURNING id`,[req.params.id,req.user.id]);res.json({read:!!q.rowCount})}catch(e){res.status(500).json({error:'Could not update notification.'})}});
// Availability
app.get('/api/availability/:userId',async(req,res)=>{try{const {rows}=await pool.query('SELECT weekday,start_time,end_time,available FROM availability WHERE user_id=$1 ORDER BY weekday',[req.params.userId]);res.json(rows)}catch(e){res.status(500).json({error:'Could not load availability.'})}});
app.put('/api/availability',jwtUser,async(req,res)=>{try{const items=Array.isArray(req.body.items)?req.body.items:[];for(const x of items){await pool.query(`INSERT INTO availability(user_id,weekday,start_time,end_time,available) VALUES($1,$2,$3,$4,$5) ON CONFLICT(user_id,weekday) DO UPDATE SET start_time=EXCLUDED.start_time,end_time=EXCLUDED.end_time,available=EXCLUDED.available`,[req.user.id,Number(x.weekday),x.start_time||null,x.end_time||null,x.available!==false])}res.json({success:true})}catch(e){res.status(500).json({error:'Could not save availability.'})}});

// SabiLinka growth features: verification, Pro trial, launch boost, worker profile and Discover.
app.get('/api/worker/profile', jwtUser, async (req,res)=>{try{
  if(req.user.role!=='worker') return res.status(403).json({error:'Only professional accounts can use this profile manager.'});
  const {rows}=await pool.query(`SELECT l.id,l.name,l.category,l.city,l.state,l.description,l.starting_price_kobo,l.service_area,l.emergency_available,l.response_rate,l.completed_jobs,l.pro_until,l.verification_status,l.verification_requested_at,l.rating,l.reviews FROM listings l WHERE (l.owner_user_id=$1 OR (l.owner_user_id IS NULL AND LOWER(l.email)=LOWER($2))) ORDER BY l.created_at DESC LIMIT 50`,[req.user.id,req.user.email]);
  const av=await pool.query('SELECT weekday,start_time,end_time,available FROM availability WHERE user_id=$1 ORDER BY weekday',[req.user.id]);
  res.json({listings:rows,availability:av.rows});
}catch(e){console.error('Worker profile:',e);res.status(500).json({error:'Could not load your professional profile.'})}});
app.patch('/api/worker/listings/:id',jwtUser,async(req,res)=>{try{
  if(req.user.role!=='worker') return res.status(403).json({error:'Only professional accounts can edit professional settings.'});
  const found=await pool.query('SELECT * FROM listings WHERE id=$1 LIMIT 1',[req.params.id]);
  if(!found.rowCount || !accountOwns(req,found.rows[0])) return res.status(404).json({error:'Listing not found.'});
  const starting=req.body.starting_price_naira===''||req.body.starting_price_naira==null?null:Math.round(Number(req.body.starting_price_naira)*100);
  if(starting!==null && (!Number.isFinite(starting)||starting<0||starting>1000000000)) return res.status(400).json({error:'Enter a valid starting price.'});
  const emergency=Boolean(req.body.emergency_available);
  const updated=await pool.query(`UPDATE listings SET starting_price_kobo=$1,service_area=$2,emergency_available=$3,description=$4 WHERE id=$5 RETURNING id,name,category,starting_price_kobo,service_area,emergency_available,description`,[starting,clean(req.body.service_area,300),emergency,clean(req.body.description,1000),req.params.id]);
  res.json({listing:updated.rows[0]});
}catch(e){console.error('Worker listing update:',e);res.status(500).json({error:'Could not save professional settings.'})}});
app.post('/api/listings/:id/verification-request',jwtUser,async(req,res)=>{try{
  const found=await pool.query('SELECT * FROM listings WHERE id=$1 LIMIT 1',[req.params.id]);
  if(!found.rowCount || !accountOwns(req,found.rows[0])) return res.status(404).json({error:'Listing not found.'});
  if(req.user.role!=='worker') return res.status(403).json({error:'Only professional accounts can request professional verification.'});
  await pool.query(`UPDATE listings SET verification_status='pending',verification_requested_at=NOW() WHERE id=$1`,[req.params.id]);
  res.json({requested:true,message:'Verification request submitted. SabiLinka will review the listing.'});
}catch(e){res.status(500).json({error:'Could not submit verification request.'})}});
app.post('/api/listings/:id/launch-boost',jwtUser,async(req,res)=>{try{
  const found=await pool.query('SELECT * FROM listings WHERE id=$1 LIMIT 1',[req.params.id]);
  if(!found.rowCount || !accountOwns(req,found.rows[0])) return res.status(404).json({error:'Listing not found.'});
  if(found.rows[0].status!=='approved') return res.status(400).json({error:'Only an approved listing can be boosted.'});
  const existing=await pool.query(`SELECT id FROM promotion_requests WHERE listing_id=$1 AND kind='launch_free_boost' LIMIT 1`,[req.params.id]);
  if(existing.rowCount) return res.status(409).json({error:'Your free launch boost has already been used for this listing.'});
  const end=new Date(Date.now()+7*24*60*60*1000);
  await pool.query(`INSERT INTO promotion_requests(listing_id,user_id,kind,status,processed_at) VALUES($1,$2,'launch_free_boost','approved',NOW())`,[req.params.id,req.user.id]);
  await pool.query(`INSERT INTO promotions(listing_id,kind,starts_at,ends_at,status) VALUES($1,'launch_free_boost',NOW(),$2,'active')`,[req.params.id,end.toISOString()]);
  res.json({boosted:true,ends_at:end.toISOString(),message:'Your 7-day launch boost is active.'});
}catch(e){console.error('Launch boost:',e);res.status(500).json({error:'Could not activate the launch boost.'})}});
app.post('/api/worker/pro-trial',jwtUser,async(req,res)=>{try{
  if(req.user.role!=='worker') return res.status(403).json({error:'Only professional accounts can use Pro.'});
  const found=await pool.query('SELECT * FROM listings WHERE id=$1 LIMIT 1',[req.body.listing_id]);
  if(!found.rowCount || !accountOwns(req,found.rows[0])) return res.status(404).json({error:'Listing not found.'});
  const current=found.rows[0].pro_until && new Date(found.rows[0].pro_until)>new Date()?new Date(found.rows[0].pro_until):new Date();
  const end=new Date(current.getTime()+30*24*60*60*1000);
  await pool.query('UPDATE listings SET pro_until=$1 WHERE id=$2',[end.toISOString(),req.body.listing_id]);
  res.json({pro:true,pro_until:end.toISOString(),message:'30-day SabiLinka Pro trial activated.'});
}catch(e){res.status(500).json({error:'Could not activate Pro trial.'})}});

app.get('/api/discover',async(req,res)=>{try{
  const {rows}=await pool.query(`SELECT p.id,p.caption,p.created_at,u.id AS user_id,u.name,l.id AS listing_id,l.name AS listing_name,l.category,l.city,CASE WHEN p.image_data IS NOT NULL THEN 'data:'||p.image_mime||';base64,'||p.image_data ELSE NULL END AS image FROM discover_posts p JOIN users u ON u.id=p.user_id LEFT JOIN listings l ON l.id=p.listing_id ORDER BY p.created_at DESC LIMIT 100`);
  res.json(rows);
}catch(e){res.status(500).json({error:'Could not load Discover.'})}});
app.post('/api/discover',jwtUser,async(req,res)=>{try{
  const caption=clean(req.body.caption,1000); if(!caption && !req.body.image) return res.status(400).json({error:'Add a caption or work photo.'});
  let imageData=null,imageMime=null;
  if(req.body.image){ const photo=decodeDataImage(req.body.image,350000,'Discover image'); imageData=photo.data; imageMime=photo.mime; }
  const listingId=clean(req.body.listing_id,80)||null;
  if(listingId){ const own=await pool.query('SELECT * FROM listings WHERE id=$1 LIMIT 1',[listingId]); if(!own.rowCount||!accountOwns(req,own.rows[0])) return res.status(403).json({error:'You can only attach your own listing.'}); }
  const {rows}=await pool.query(`INSERT INTO discover_posts(user_id,listing_id,caption,image_data,image_mime) VALUES($1,$2,$3,$4,$5) RETURNING id,caption,created_at`,[req.user.id,listingId,caption,imageData,imageMime]);
  res.status(201).json({post:rows[0]});
}catch(e){console.error('Discover post:',e);res.status(e.status||500).json({error:e.message||'Could not publish your post.'})}});
app.delete('/api/discover/:id',jwtUser,async(req,res)=>{try{const q=await pool.query('DELETE FROM discover_posts WHERE id=$1 AND user_id=$2 RETURNING id',[req.params.id,req.user.id]);if(!q.rowCount)return res.status(404).json({error:'Post not found.'});res.json({deleted:true})}catch(e){res.status(500).json({error:'Could not delete post.'})}});

// Reports and blocks: report endpoint is available without exposing personal data.
app.post('/api/reports',jwtUser,async(req,res)=>{try{const q=await pool.query(`INSERT INTO reports(reporter_user_id,listing_id,reported_user_id,reason,details) VALUES($1,$2,$3,$4,$5) RETURNING id,status`,[req.user.id,req.body.listing_id||null,req.body.reported_user_id||null,clean(req.body.reason,120),clean(req.body.details,1500)]);res.status(201).json({report:q.rows[0]})}catch(e){res.status(500).json({error:'Could not submit report.'})}});
// Business analytics + promoted listings are admin-controlled; owners can read their own metrics.
app.post('/api/listings/:id/view',async(req,res)=>{try{
  const found=await pool.query("SELECT id FROM listings WHERE id=$1 AND status='approved' LIMIT 1",[req.params.id]);
  if(!found.rowCount)return res.status(404).json({error:'Listing not found.'});
  await pool.query("INSERT INTO analytics_events(listing_id,user_id,event_type,metadata) VALUES($1,NULL,'profile_view',$2)",[req.params.id,JSON.stringify({source:clean(req.body?.source,40)||'public_profile'})]);
  res.status(201).json({ok:true});
}catch(e){res.status(500).json({error:'Could not record profile view.'})}});
app.post('/api/analytics',jwtUser,async(req,res)=>{try{await pool.query(`INSERT INTO analytics_events(listing_id,user_id,event_type,metadata) VALUES($1,$2,$3,$4)`,[req.body.listing_id||null,req.user.id,clean(req.body.event_type,60),JSON.stringify(req.body.metadata||{})]);res.status(201).json({ok:true})}catch(e){res.status(500).json({error:'Could not record analytics.'})}});
app.get('/api/listings/:id/analytics',jwtUser,async(req,res)=>{try{const own=await pool.query('SELECT owner_user_id,email FROM listings WHERE id=$1',[req.params.id]);if(!own.rowCount||!((own.rows[0].owner_user_id&&own.rows[0].owner_user_id===req.user.id)||(!own.rows[0].owner_user_id&&String(own.rows[0].email||'').toLowerCase()===String(req.user.email||'').toLowerCase())))return res.status(403).json({error:'Not allowed.'});const {rows}=await pool.query(`SELECT event_type,COUNT(*)::int AS count FROM analytics_events WHERE listing_id=$1 GROUP BY event_type ORDER BY count DESC`,[req.params.id]);res.json(rows)}catch(e){res.status(500).json({error:'Could not load analytics.'})}});
// Rule-based smart service finder: works without an AI API key.
app.get('/api/smart-match',async(req,res)=>{try{
  const q=clean(req.query.q,200).toLowerCase();
  // Match common customer language to the actual SabiLinka catalogue.
  const rules=[
    ['Photographer',['photographer','photography','photo','photos','wedding','wedding pictures','wedding photos','pre-wedding','event photography']],
    ['Videographer',['videographer','video coverage','wedding video','event video','cinematography']],
    ['Event Planner',['event planner','wedding planner','party planner','event planning','wedding planning']],
    ['Event Decorator',['decorator','decoration','event decor','wedding decor','venue decoration']],
    ['Caterer',['caterer','catering','food for wedding','wedding food','event food']],
    ['DJ',['dj','disc jockey','music for wedding','event dj']],
    ['MC/Host',['mc','master of ceremonies','host','wedding mc']],
    ['Florist',['florist','flowers','wedding flowers','bouquet']],
    ['Makeup Artist',['makeup artist','make up artist','bridal makeup','wedding makeup']],
    ['Tailor',['tailor','dress maker','aso ebi','wedding dress']],
    ['plumb',['tap','pipe','leak','toilet','water','plumber']],
    ['electric',['light','socket','wire','power','electric','electrician']],
    ['clean',['clean','dirt','housekeeping','laundry','cleaner']],
    ['carpenter',['wood','door','cabinet','furniture','carpenter']],
    ['painter',['paint','wall','colour','color','painter']],
    ['mechanic',['car','engine','brake','tyre','tire','mechanic']]
  ];
  let category='';
  for(const [c,words] of rules){if(words.some(w=>q.includes(w))){category=c;break}}
  const params=[];
  const where=[
    "l.status='approved'",
    "l.payment_status IN ('paid','free_referral','free_launch')",
    "(l.listing_expires_at IS NULL OR l.listing_expires_at>NOW())",
    "COALESCE(own.id,byemail.id) IS NOT NULL"
  ];
  if(category){
    params.push(`%${category}%`);
    where.push(`(l.category ILIKE $${params.length} OR l.name ILIKE $${params.length} OR l.description ILIKE $${params.length})`);
  } else if(q){
    params.push(`%${q}%`);
    where.push(`(l.name ILIKE $${params.length} OR l.category ILIKE $${params.length} OR l.description ILIKE $${params.length} OR l.city ILIKE $${params.length} OR l.state ILIKE $${params.length})`);
  }
  const sql=`SELECT l.id,l.name,l.category,l.city,l.state,l.description,l.rating,l.reviews,l.verified,l.starting_price_kobo,l.service_area,l.emergency_available,l.completed_jobs,l.response_rate,l.pro_until,COALESCE(own.id,byemail.id) AS worker_id,CASE WHEN COALESCE(own.profile_photo_data,byemail.profile_photo_data) IS NOT NULL THEN 'data:'||COALESCE(own.profile_photo_mime,byemail.profile_photo_mime,'image/jpeg')||';base64,'||COALESCE(own.profile_photo_data,byemail.profile_photo_data) ELSE NULL END AS profile_photo FROM listings l LEFT JOIN users own ON own.id=l.owner_user_id AND own.role='worker' LEFT JOIN users byemail ON byemail.role='worker' AND LOWER(byemail.email)=LOWER(l.email) WHERE ${where.join(' AND ')} ORDER BY l.verified DESC,l.rating DESC,l.reviews DESC,l.created_at DESC LIMIT 20`;
  const {rows}=await pool.query(sql,params);
  res.json({category:category||null,results:rows});
}catch(e){console.error(e);res.status(500).json({error:'Smart search unavailable.'})}});

app.put('/api/profile/photo', jwtUser, async (req, res) => {
  try {
    const photo = validateProfilePhoto(req.body.profile_photo);
    if (!photo) {
      await pool.query('UPDATE users SET profile_photo_data=NULL, profile_photo_mime=NULL WHERE id=$1', [req.user.id]);
      return res.json({ message: 'Profile photo removed.', profile_photo: null });
    }
    await pool.query('UPDATE users SET profile_photo_data=$1, profile_photo_mime=$2 WHERE id=$3', [photo.data, photo.mime, req.user.id]);
    res.json({ message: 'Profile photo updated.', profile_photo: `data:${photo.mime};base64,${photo.data}` });
  } catch (e) {
    console.error('Profile photo update failed:', e);
    res.status(e.status || 500).json({ error: e.message || 'Could not update profile photo.' });
  }
});

app.put('/api/account/profile',jwtUser,async(req,res)=>{try{
  const name=clean(req.body.name,100),phone=clean(req.body.phone,40);
  if(!name)return res.status(400).json({error:'Name is required.'});
  const r=await pool.query('UPDATE users SET name=$1,phone=$2 WHERE id=$3 RETURNING id,name,email,phone,role,profile_photo_data,profile_photo_mime,created_at',[name,phone,req.user.id]);
  if(!r.rowCount)return res.status(404).json({error:'Account not found.'});
  res.json({user:{...r.rows[0],profile_photo:r.rows[0].profile_photo_data?`data:${r.rows[0].profile_photo_mime||'image/jpeg'};base64,${r.rows[0].profile_photo_data}`:null}});
}catch(e){console.error('Profile update:',e);res.status(500).json({error:'Could not update your profile.'})}});
app.put('/api/account/password',jwtUser,async(req,res)=>{try{
  const current=String(req.body.current_password||''),next=String(req.body.new_password||'');
  if(!current||!next)return res.status(400).json({error:'Current and new passwords are required.'});
  if(!isStrongPassword(next))return res.status(400).json({error:'New password must be at least 8 characters and contain a letter and a number.'});
  const user=await findUserById(req.user.id); if(!user||!(await verifyPassword(current,user.password_hash)))return res.status(401).json({error:'Current password is incorrect.'});
  const passwordHash=await hashPassword(next); await pool.query('UPDATE users SET password_hash=$1 WHERE id=$2',[passwordHash,req.user.id]);
  res.json({success:true});
}catch(e){console.error('Password update:',e);res.status(500).json({error:'Could not change your password.'})}});
app.get("/api/account", jwtUser, async (req, res) => {
  try {
    const user = await findUserById(req.user.id);
    const listings = await pool.query(
      `SELECT l.id,l.name,l.category,l.city,l.description,l.status,l.payment_status,l.payment_amount,l.verified,l.created_at,l.listing_expires_at,
              COALESCE(l.public_owner_slug, regexp_replace(lower(COALESCE(u.name,l.name)),'[^a-z0-9]+','-','g')) AS public_owner_slug,
              COALESCE(l.public_business_slug, regexp_replace(lower(l.name),'[^a-z0-9]+','-','g') || '-' || substr(replace(l.id::text,'-',''),1,8)) AS public_business_slug
       FROM listings l LEFT JOIN users u ON u.id=l.owner_user_id
       WHERE l.owner_user_id=$1 OR (l.owner_user_id IS NULL AND l.email=$2)
       ORDER BY l.created_at DESC LIMIT 100`, [req.user.id, req.user.email]
    );
    const referrals = await pool.query(
      `SELECT code,successful_referrals,free_credits,created_at FROM referral_codes
       WHERE owner_user_id=$1 OR (owner_user_id IS NULL AND owner_email=$2)
       ORDER BY created_at DESC`, [req.user.id, req.user.email]
    );
    const role = user.role === 'worker' ? 'worker' : 'customer';
    res.json({ user: { id: user.id, name: user.name, email: user.email, phone: user.phone || '', role, profile_photo: user.profile_photo_data ? `data:${user.profile_photo_mime || 'image/jpeg'};base64,${user.profile_photo_data}` : null, created_at: user.created_at }, role, listings: listings.rows, referrals: referrals.rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Could not load your account." });
  }
});


const trackingSubscribers = new Map(); // sessionId -> Set<Response>
function publishTracking(sessionId, payload) {
  const clients = trackingSubscribers.get(sessionId);
  if (!clients) return;
  const msg = `event: location\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of clients) {
    try { res.write(msg); } catch { clients.delete(res); }
  }
}
function haversineKm(aLat,aLng,bLat,bLng){
  if (![aLat,aLng,bLat,bLng].every(Number.isFinite)) return null;
  const R=6371, dLat=(bLat-aLat)*Math.PI/180, dLng=(bLng-aLng)*Math.PI/180;
  const x=Math.sin(dLat/2)**2+Math.cos(aLat*Math.PI/180)*Math.cos(bLat*Math.PI/180)*Math.sin(dLng/2)**2;
  return R*2*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));
}
function trackingPayload(row){
  const customer = row.customer_sharing && Number.isFinite(row.customer_latitude) && Number.isFinite(row.customer_longitude)
    ? {latitude:row.customer_latitude,longitude:row.customer_longitude,updated_at:row.last_customer_at}:null;
  const worker = row.worker_sharing && Number.isFinite(row.worker_latitude) && Number.isFinite(row.worker_longitude)
    ? {latitude:row.worker_latitude,longitude:row.worker_longitude,updated_at:row.last_worker_at}:null;
  const distance_km = customer && worker ? haversineKm(customer.latitude,customer.longitude,worker.latitude,worker.longitude) : null;
  return {id:row.id,status:row.status,customer,worker,distance_km,updated_at:new Date().toISOString()};
}

function accountOwns(req, row) {
  return row && ((row.owner_user_id && row.owner_user_id === req.user.id) ||
    (!row.owner_user_id && String(row.email).toLowerCase() === req.user.email.toLowerCase()));
}
app.patch("/api/account/listings/:id", jwtUser, async (req, res) => {
  const fields = {};
  for (const key of ["name","category","city","description"]) {
    if (req.body[key] !== undefined) fields[key] = clean(req.body[key], key === "description" ? 1000 : 120);
  }
  if (fields.category && !acceptedCategories.has(fields.category)) return res.status(400).json({ error: "Invalid category." });
  if (fields.name !== undefined && !fields.name) return res.status(400).json({ error: "Business name is required." });
  if (fields.city !== undefined && !fields.city) return res.status(400).json({ error: "City is required." });
  try {
    const found = await pool.query("SELECT * FROM listings WHERE id=$1 LIMIT 1", [req.params.id]);
    if (!found.rowCount || !accountOwns(req, found.rows[0])) return res.status(404).json({ error: "Listing not found." });
    const keys = Object.keys(fields);
    if (!keys.length) return res.status(400).json({ error: "No valid changes." });
    const values = keys.map(k => fields[k]);
    const sets = keys.map((k, i) => `${k}=$${i + 1}`);
    values.push(req.params.id);
    const updated = await pool.query(`UPDATE listings SET ${sets.join(", ")} WHERE id=$${values.length} RETURNING id,name,category,city,description,status,verified`, values);
    res.json({ listing: updated.rows[0] });
  } catch { res.status(500).json({ error: "Could not update listing." }); }
});
app.delete("/api/account/listings/:id", jwtUser, async (req, res) => {
  try {
    const found = await pool.query("SELECT * FROM listings WHERE id=$1 LIMIT 1", [req.params.id]);
    if (!found.rowCount || !accountOwns(req, found.rows[0])) return res.status(404).json({ error: "Listing not found." });
    await pool.query("UPDATE listings SET status='rejected' WHERE id=$1", [req.params.id]);
    res.json({ message: "Listing hidden from public search." });
  } catch { res.status(500).json({ error: "Could not update listing." }); }
});

app.post("/api/admin/login", loginLimiter, (req, res) => {
  const email = normalizeEmail(req.body.email);
  const password = String(req.body.password || "");
  const adminEmail = normalizeEmail(process.env.ADMIN_EMAIL);
  const adminPassword = String(process.env.ADMIN_PASSWORD || "");
  if (!adminEmail || !adminPassword || !safeEqual(email, adminEmail) || !safeEqual(password, adminPassword)) {
    return res.status(401).json({ error: "Invalid admin credentials." });
  }
  const token = jwt.sign({ role: "admin", email: adminEmail }, process.env.JWT_SECRET, { expiresIn: "8h" });
  res.json({ token });
});

app.get('/api/admin/disputes',jwtAdmin,async(req,res)=>{try{const {rows}=await pool.query(`SELECT d.*,b.status AS booking_status,b.agreed_amount_kobo,cu.name AS customer_name,cu.email AS customer_email,wu.name AS worker_name,wu.email AS worker_email,COALESCE(l.name,'Service request booking') AS listing_name FROM booking_disputes d JOIN bookings b ON b.id=d.booking_id JOIN users cu ON cu.id=b.customer_user_id LEFT JOIN users wu ON wu.id=b.worker_user_id LEFT JOIN listings l ON l.id=b.listing_id ORDER BY d.created_at DESC LIMIT 200`);res.json(rows)}catch(e){res.status(500).json({error:'Could not load disputes.'})}});
app.get("/api/admin/stats", jwtAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT COUNT(*)::int total,
      COUNT(*) FILTER(WHERE status='pending')::int pending,
      COUNT(*) FILTER(WHERE status='approved')::int approved,
      COUNT(*) FILTER(WHERE status='rejected')::int rejected,
      COUNT(*) FILTER(WHERE verified=true)::int verified,
      COUNT(*) FILTER(WHERE featured=true)::int featured,
      COALESCE((SELECT SUM(successful_referrals) FROM referral_codes),0)::int referrals,
      COALESCE((SELECT SUM(free_credits) FROM referral_codes),0)::int free_credits
      FROM listings`);
    res.json(rows[0]);
  } catch { res.status(500).json({ error: "Could not load statistics." }); }
});

app.get("/api/admin/listings", jwtAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query("SELECT * FROM listings ORDER BY created_at DESC");
    res.json(rows);
  } catch { res.status(500).json({ error: "Could not load listings." }); }
});

app.patch("/api/admin/listings/:id", jwtAdmin, async (req, res) => {
  const sets = [], values = [];
  if (["pending","approved","rejected"].includes(req.body.status)) { values.push(req.body.status); sets.push(`status=$${values.length}`); }
  if (typeof req.body.verified === "boolean") { values.push(req.body.verified); sets.push(`verified=$${values.length}`); values.push(req.body.verified?'verified':'unverified'); sets.push(`verification_status=$${values.length}`); }
  if (typeof req.body.featured === "boolean") { values.push(req.body.featured); sets.push(`featured=$${values.length}`); }
  if (typeof req.body.verification_status === "string" && ['unverified','pending','verified','rejected'].includes(req.body.verification_status)) { values.push(req.body.verification_status); sets.push(`verification_status=$${values.length}`); }
  if (req.body.pro_until !== undefined) { values.push(req.body.pro_until || null); sets.push(`pro_until=$${values.length}`); }
  if (req.body.rating !== undefined) { values.push(Math.max(0, Math.min(5, Number(req.body.rating) || 0))); sets.push(`rating=$${values.length}`); }
  if (req.body.reviews !== undefined) { values.push(Math.max(0, parseInt(req.body.reviews, 10) || 0)); sets.push(`reviews=$${values.length}`); }
  if (!sets.length) return res.status(400).json({ error: "No valid changes." });
  values.push(req.params.id);
  try {
    const { rows } = await pool.query(`UPDATE listings SET ${sets.join(", ")} WHERE id=$${values.length} RETURNING *`, values);
    if (!rows.length) return res.status(404).json({ error: "Listing not found." });
    res.json(rows[0]);
  } catch { res.status(500).json({ error: "Could not update listing." }); }
});

app.delete("/api/admin/listings/:id", jwtAdmin, async (req, res) => {
  try {
    const result = await pool.query("DELETE FROM listings WHERE id=$1", [req.params.id]);
    if (!result.rowCount) return res.status(404).json({ error: "Listing not found." });
    res.json({ message: "Deleted." });
  } catch { res.status(500).json({ error: "Could not delete listing." }); }
});

app.get("/api/admin/referrals", jwtAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT code,owner_name,owner_email,successful_referrals,free_credits,created_at FROM referral_codes ORDER BY successful_referrals DESC,created_at DESC"
    );
    res.json(rows);
  } catch { res.status(500).json({ error: "Could not load referrals." }); }
});

app.get("/admin", (req, res) => res.sendFile(path.join(__dirname, "private-admin.html")));
app.get("/admin.css", (req, res) => res.sendFile(path.join(__dirname, "public", "admin.css")));
app.get("/admin.js", (req, res) => res.sendFile(path.join(__dirname, "public", "admin.js")));
app.get(["/admin.html","/private-admin.html"], (req, res) => res.status(404).send("Not found."));
app.get(["/login","/login.html"], (req,res)=>res.sendFile(path.join(__dirname,"public","login.html")));
app.get(["/signup","/signup.html"], (req,res)=>res.sendFile(path.join(__dirname,"public","signup.html")));
app.get(["/verify","/verify.html"], (req,res)=>res.redirect("/verify-email.html"));
app.get(["/forgot-password","/forgot-password.html"], (req,res)=>res.sendFile(path.join(__dirname,"public","forgot-password.html")));
app.get(["/reset-password","/reset-password.html"], (req,res)=>res.sendFile(path.join(__dirname,"public","reset-password.html")));
app.get(["/find-worker","/find-worker.html"], (req,res)=>res.redirect("/professionals.html"));
app.get(["/worker-profile","/worker-profile.html"], (req,res)=>res.redirect("/professional.html"));
app.get("/worker-profile/:id",(req,res)=>res.redirect(`/professional.html?id=${encodeURIComponent(req.params.id)}`));
app.get(["/service-request","/service-request.html"], (req,res)=>res.sendFile(path.join(__dirname,"public","service-request.html")));
app.get(["/service-request-details","/service-request-details.html"], (req,res)=>res.sendFile(path.join(__dirname,"public","service-request-details.html")));
app.get(["/chat","/chat.html"], (req,res)=>res.sendFile(path.join(__dirname,"public","chat.html")));
app.get(["/tracking","/tracking.html"], (req,res)=>res.sendFile(path.join(__dirname,"public","tracking.html")));
app.get(["/worker-tracking","/worker-tracking.html"], (req,res)=>res.sendFile(path.join(__dirname,"public","worker-tracking.html")));
app.get(["/customer-profile","/customer-profile.html"], (req,res)=>res.sendFile(path.join(__dirname,"public","customer-profile.html")));
app.get(["/worker-requests","/worker-requests.html"], (req,res)=>res.sendFile(path.join(__dirname,"public","worker-requests.html")));
app.get(["/notifications","/notifications.html"], (req,res)=>res.sendFile(path.join(__dirname,"public","notifications.html")));
app.get(["/settings","/settings.html"], (req,res)=>res.sendFile(path.join(__dirname,"public","settings.html")));
app.get(["/services","/services/"], (req,res)=>res.sendFile(path.join(__dirname,"public","services.html")));
app.get("/professionals", (req,res)=>res.sendFile(path.join(__dirname,"public","professionals.html")));
app.get("/professional", (req,res)=>res.sendFile(path.join(__dirname,"public","professional.html")));
app.get("/how-it-works", (req,res)=>res.redirect("/about.html"));
app.get("/for-businesses", (req,res)=>res.redirect("/list-business.html"));

app.use((err, req, res, next) => {
  console.error(err);
  if (err.message === "CORS origin denied") return res.status(403).json({ error: "CORS origin denied." });
  if (err instanceof SyntaxError && err.status === 400 && "body" in err) return res.status(400).json({ error: "Invalid JSON request body." });
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") return res.status(413).json({error:"That document is too large. Maximum size is 10 MB."});
    return res.status(400).json({error:"The document upload could not be completed."});
  }
  if (err && /Unexpected field/.test(err.message||"")) return res.status(400).json({error:"Please use the document attachment button."});
  if (err && /document type is not supported/i.test(err.message||"")) return res.status(400).json({error:err.message});
  res.status(500).json({ error: "Internal server error." });
});

app.get("/trust", (req,res)=>res.sendFile(path.join(__dirname,"public","trust.html")));
app.get("*", (req, res) => res.status(404).sendFile(path.join(__dirname, "public", "404.html")));

function splitSqlStatements(sql) {
  const statements = [];
  let current = "";
  let single = false;
  let double = false;
  let lineComment = false;
  let blockComment = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (lineComment) {
      current += ch;
      if (ch === "\n") lineComment = false;
      continue;
    }
    if (blockComment) {
      current += ch;
      if (ch === "*" && next === "/") {
        current += next;
        i++;
        blockComment = false;
      }
      continue;
    }
    if (!single && !double && ch === "-" && next === "-") {
      current += ch + next;
      i++;
      lineComment = true;
      continue;
    }
    if (!single && !double && ch === "/" && next === "*") {
      current += ch + next;
      i++;
      blockComment = true;
      continue;
    }
    if (ch === "'" && !double) {
      current += ch;
      if (single && next === "'") {
        current += next;
        i++;
      } else {
        single = !single;
      }
      continue;
    }
    if (ch === '"' && !single) {
      current += ch;
      if (double && next === '"') {
        current += next;
        i++;
      } else {
        double = !double;
      }
      continue;
    }
    if (ch === ";" && !single && !double) {
      if (current.trim()) statements.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}

async function initDatabase() {
  const fs = require("fs");
  const sql = fs.readFileSync(path.join(__dirname, "postgresql.sql"), "utf8");
  const statements = splitSqlStatements(sql);
  if (!statements.length) throw new Error("Database schema is empty.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (let i = 0; i < statements.length; i++) {
      try {
        await client.query(statements[i]);
      } catch (e) {
        const preview = statements[i].replace(/\s+/g, " ").slice(0, 500);
        console.error("Database schema statement failed:", {
          statement_number: i + 1,
          code: e && e.code,
          message: e && e.message,
          position: e && e.position,
          detail: e && e.detail,
          hint: e && e.hint,
          routine: e && e.routine,
          statement: preview
        });
        throw e;
      }
    }
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }

  // Keep these two foreign keys idempotent without using a PostgreSQL DO/dollar-quoted block.
  const constraints = [
    {
      name: "bookings_service_request_fk",
      sql: "ALTER TABLE bookings ADD CONSTRAINT bookings_service_request_fk FOREIGN KEY(service_request_id) REFERENCES service_requests(id) ON DELETE SET NULL"
    },
    {
      name: "bookings_quote_fk",
      sql: "ALTER TABLE bookings ADD CONSTRAINT bookings_quote_fk FOREIGN KEY(quote_id) REFERENCES quotes(id) ON DELETE SET NULL"
    }
  ];
  for (const constraint of constraints) {
    const exists = await pool.query("SELECT 1 FROM pg_constraint WHERE conname=$1 LIMIT 1", [constraint.name]);
    if (!exists.rowCount) {
      try {
        await pool.query(constraint.sql);
      } catch (e) {
        if (e && e.code !== "42710") throw e;
      }
    }
  }
  await ensureAuthSchema();
}

app.listen(PORT, "0.0.0.0", () => console.log(`SabiLinka listening on ${PORT}`));

(async () => {
  const maxAttempts = 8;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await initDatabase();
      await initWebPush();
      databaseReady = true;
      databaseStartupError = null;
      console.log("SabiLinka database initialization completed.");
      return;
    } catch (e) {
      databaseReady = false;
      databaseStartupError = e;
      console.error(`Database initialization attempt ${attempt}/${maxAttempts} failed:`, e);
      if (attempt < maxAttempts) {
        const delay = Math.min(30000, 2000 * attempt);
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }
  console.error("Database initialization did not complete after startup retries. The process will remain available for health diagnostics; /api endpoints will return 503 until the service is restarted with a working database.");
})();


