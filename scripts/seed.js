require('dotenv').config();
const mongoose = require('mongoose');

const Admin = require('../models/Admin');
const Brand = require('../models/Brand');
const Category = require('../models/Category');
const Product = require('../models/Product');
const Gallery = require('../models/Gallery');
const HeroSlide = require('../models/HeroSlide');
const Message = require('../models/Message');
const Quote = require('../models/Quote');


const DATABASE_URL = process.env.DATABASE_URL || 'mongodb://localhost:27017/homefixtures';
const DEMO_ADMIN_EMAIL = (process.env.SEED_ADMIN_EMAIL || 'admin@homefixtures.com').toLowerCase();
const DEMO_ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || 'ChangeMe123!';
const DEMO_ADMIN_NAME = process.env.SEED_ADMIN_NAME || 'HomeFixtures Administrator';
const DEMO_COMPANY = process.env.SEED_COMPANY_NAME || 'HomeFixtures Kitchen and Bath';
const DEMO_PHONE = process.env.SEED_ADMIN_PHONE || '000-000-0000';

// Seed media are deliberately marked as placeholders. Replace with real Cloudinary assets.
const demoImage = (name, alt = '') => ({
  url: `https://placehold.co/1200x900/png?text=${encodeURIComponent(name)}`,
  publicId: `seed-placeholder/${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
  ...(alt ? { alt } : {})
});

async function upsertBy(Model, filter, data) {
  return Model.findOneAndUpdate(filter, { $setOnInsert: data }, {
    upsert: true, new: true, setDefaultsOnInsert: true
  });
}

async function seed() {
  await mongoose.connect(DATABASE_URL);
  console.log(`Connected to ${DATABASE_URL}`);

  // 1. Admin: create only if absent so rerunning never resets an existing password.
  let admin = await Admin.findOne({ email: DEMO_ADMIN_EMAIL });
  if (!admin) {
    admin = await Admin.create({
      name: DEMO_ADMIN_NAME,
      email: DEMO_ADMIN_EMAIL,
      password: DEMO_ADMIN_PASSWORD,
      phone: DEMO_PHONE,
      companyName: DEMO_COMPANY,
      role: 'superadmin',
      isActive: true,
      address: { city: 'Albany', state: 'NY', country: 'USA' }
    });
    console.log(`Created demo admin: ${DEMO_ADMIN_EMAIL}`);
  } else {
    console.log(`Admin already exists: ${DEMO_ADMIN_EMAIL} (password unchanged)`);
  }

  // 2. Product categories
  const categoryRows = [
    { name: 'Vanities', slug: 'vanities', description: 'Bathroom vanities selected for style, storage, and everyday durability.', displayOrder: 1 },
    { name: 'Tiles', slug: 'tiles', description: 'Wall and floor tiles for kitchens, bathrooms, and complete renovations.', displayOrder: 2 },
    { name: 'Countertops', slug: 'countertops', description: 'Premium countertop surfaces for kitchens and bathrooms.', displayOrder: 3 },
    { name: 'Sinks', slug: 'sinks', description: 'Kitchen and bathroom sinks in practical, timeless designs.', displayOrder: 4 },
    { name: 'Kitchen Cabinets', slug: 'kitchen-cabinets', description: 'Kitchen cabinetry combining thoughtful storage and refined finishes.', displayOrder: 5 }
  ];
  const categories = {};
  for (const row of categoryRows) {
    const doc = await upsertBy(Category, { slug: row.slug }, {
      ...row, image: demoImage(row.slug, `${row.name} collection`), isActive: true,
      metaTitle: `${row.name} | HomeFixtures`, metaDescription: row.description
    });
    categories[row.slug] = doc;
  }

  // 3. Supplier / manufacturer brands
  const brandRows = [
    { name: 'HomeFixtures Select', slug: 'homefixtures-select', description: 'A curated selection of kitchen and bath essentials.' },
    { name: 'Heritage Surface Co.', slug: 'heritage-surface-co', description: 'Decorative and durable surface materials.' },
    { name: 'Northline Cabinetry', slug: 'northline-cabinetry', description: 'Functional cabinetry with clean, modern styling.' }
  ];
  const brands = {};
  for (let i = 0; i < brandRows.length; i++) {
    const row = brandRows[i];
    // Original schema has no slug field; name is the stable seed key.
    brands[row.slug] = await upsertBy(Brand, { name: row.name }, {
      name: row.name,
      logo: { url: `https://placehold.co/500x250/png?text=${encodeURIComponent(row.name)}`, publicId: `seed-placeholder/brand-${row.slug}` },
      website: '', description: row.description, isActive: true, displayOrder: i + 1, showInFooter: true
    });
  }

  // Product catalog: 25 demo products across the five HomeFixtures collections.
  // Prices are illustrative USD values; confirm units/pricing before production.
  const productRows = [
    // VANITIES
    { name: 'Modern Floating Double Vanity', slug: 'modern-floating-double-vanity', category: 'vanities', brand: 'homefixtures-select', price: 1299, shortDescription: 'A contemporary double-sink vanity with generous storage.', description: 'A contemporary floating double vanity designed to bring clean lines, practical storage, and a refined finish to the bathroom.', specifications: { material: 'Engineered wood', color: 'Navy', finish: 'Matte', numberOfSinks: 2, cabinetMaterial: 'Plywood', dimensions: { width: 60, height: 22, depth: 20, unit: 'inch' } }, features: ['Double-sink configuration', 'Soft-close storage', 'Wall-mounted design'], tags: ['bathroom', 'double vanity', 'modern'] },
    { name: 'Ribbed Walnut Single Vanity', slug: 'ribbed-walnut-single-vanity', category: 'vanities', brand: 'homefixtures-select', price: 899, shortDescription: 'A warm walnut vanity with textured contemporary fronts.', description: 'A single-sink vanity with a warm wood appearance and practical bathroom storage.', specifications: { material: 'Engineered wood', color: 'Walnut', finish: 'Textured', numberOfSinks: 1, cabinetMaterial: 'Plywood', dimensions: { width: 36, height: 34, depth: 21, unit: 'inch' } }, features: ['Textured drawer fronts', 'Soft-close drawers', 'Freestanding installation'], tags: ['bathroom', 'single vanity', 'walnut'] },
    { name: 'White Shaker Bathroom Vanity', slug: 'white-shaker-bathroom-vanity', category: 'vanities', brand: 'homefixtures-select', price: 749, shortDescription: 'Classic white shaker styling with useful cabinet storage.', description: 'A versatile white shaker vanity designed for traditional and transitional bathrooms.', specifications: { material: 'Plywood', color: 'White', finish: 'Satin', numberOfSinks: 1, cabinetMaterial: 'Plywood', dimensions: { width: 30, height: 34, depth: 21, unit: 'inch' } }, features: ['Shaker-style doors', 'Adjustable shelf', 'Durable finish'], tags: ['bathroom', 'shaker', 'white vanity'] },
    { name: 'Matte Black Wall-Mount Vanity', slug: 'matte-black-wall-mount-vanity', category: 'vanities', brand: 'homefixtures-select', price: 1099, shortDescription: 'A streamlined wall-mounted vanity in matte black.', description: 'A modern wall-mounted vanity with a bold matte finish and concealed storage.', specifications: { material: 'Engineered wood', color: 'Matte black', finish: 'Matte', numberOfSinks: 1, cabinetMaterial: 'Plywood', dimensions: { width: 48, height: 20, depth: 19, unit: 'inch' } }, features: ['Floating installation', 'Soft-close drawers', 'Minimalist profile'], tags: ['bathroom', 'floating vanity', 'black'] },
    { name: 'Natural Oak Double Vanity', slug: 'natural-oak-double-vanity', category: 'vanities', brand: 'homefixtures-select', price: 1599, shortDescription: 'A natural oak-look double vanity for spacious bathrooms.', description: 'A double vanity with a natural oak appearance and generous shared bathroom storage.', specifications: { material: 'Engineered wood', color: 'Natural oak', finish: 'Wood grain', numberOfSinks: 2, cabinetMaterial: 'Plywood', dimensions: { width: 60, height: 34, depth: 22, unit: 'inch' } }, features: ['Double-sink layout', 'Soft-close storage', 'Natural wood appearance'], tags: ['bathroom', 'double vanity', 'oak'] },

    // TILES
    { name: 'Carrara Look Porcelain Tile', slug: 'carrara-look-porcelain-tile', category: 'tiles', brand: 'heritage-surface-co', price: 6.49, shortDescription: 'Marble-look porcelain tile for walls and floors.', description: 'A versatile porcelain tile with a classic marble-inspired appearance for residential and commercial interiors.', specifications: { material: 'Porcelain', color: 'White and gray', finish: 'Polished', tileSize: '12 x 24 inch', tileType: 'Porcelain' }, features: ['Easy-care surface', 'Marble-inspired pattern', 'Indoor application'], tags: ['tile', 'porcelain', 'marble look'] },
    { name: 'Matte White Subway Tile', slug: 'matte-white-subway-tile', category: 'tiles', brand: 'heritage-surface-co', price: 3.99, shortDescription: 'A clean matte subway tile for kitchens and bathrooms.', description: 'A timeless rectangular ceramic tile suitable for backsplashes, shower walls, and accent areas.', specifications: { material: 'Ceramic', color: 'White', finish: 'Matte', tileSize: '3 x 12 inch', tileType: 'Wall tile' }, features: ['Classic subway format', 'Matte surface', 'Easy-to-coordinate color'], tags: ['tile', 'subway tile', 'backsplash'] },
    { name: 'Charcoal Slate-Look Porcelain Tile', slug: 'charcoal-slate-look-porcelain-tile', category: 'tiles', brand: 'heritage-surface-co', price: 5.79, shortDescription: 'A dark stone-look tile for contemporary spaces.', description: 'A porcelain tile with a charcoal slate-inspired appearance for modern floors and feature walls.', specifications: { material: 'Porcelain', color: 'Charcoal', finish: 'Textured', tileSize: '24 x 24 inch', tileType: 'Floor tile' }, features: ['Stone-inspired design', 'Textured finish', 'Indoor application'], tags: ['tile', 'porcelain', 'slate look'] },
    { name: 'Beige Travertine-Look Tile', slug: 'beige-travertine-look-tile', category: 'tiles', brand: 'heritage-surface-co', price: 6.25, shortDescription: 'Warm travertine-inspired styling in durable porcelain.', description: 'A neutral beige porcelain tile that brings a natural stone appearance to floors and walls.', specifications: { material: 'Porcelain', color: 'Beige', finish: 'Matte', tileSize: '12 x 24 inch', tileType: 'Porcelain' }, features: ['Warm neutral tone', 'Stone-inspired pattern', 'Low-maintenance surface'], tags: ['tile', 'beige', 'travertine look'] },
    { name: 'Glossy Sage Green Ceramic Tile', slug: 'glossy-sage-green-ceramic-tile', category: 'tiles', brand: 'heritage-surface-co', price: 7.15, shortDescription: 'A soft green accent tile with a glossy finish.', description: 'A decorative ceramic wall tile designed for backsplashes, niches, and feature walls.', specifications: { material: 'Ceramic', color: 'Sage green', finish: 'Glossy', tileSize: '4 x 4 inch', tileType: 'Wall tile' }, features: ['Decorative color', 'Glossy glaze', 'Accent-wall application'], tags: ['tile', 'green tile', 'ceramic'] },

    // COUNTERTOPS
    { name: 'Calacatta Quartz Countertop', slug: 'calacatta-quartz-countertop', category: 'countertops', brand: 'heritage-surface-co', price: 89, shortDescription: 'Bright quartz surface with elegant veining.', description: 'A premium quartz countertop option with a light background and refined veining for kitchens and bathrooms.', specifications: { material: 'Quartz', color: 'White with gray veining', finish: 'Polished', countertopMaterial: 'Engineered quartz', thickness: 3 }, features: ['Low-maintenance surface', 'Elegant veining', 'Suitable for kitchens and baths'], tags: ['countertop', 'quartz', 'kitchen'] },
    { name: 'Carrara White Quartz Countertop', slug: 'carrara-white-quartz-countertop', category: 'countertops', brand: 'heritage-surface-co', price: 79, shortDescription: 'A soft white quartz surface with subtle gray movement.', description: 'A versatile engineered quartz surface suited to kitchens, bathroom vanities, and laundry rooms.', specifications: { material: 'Quartz', color: 'White and soft gray', finish: 'Polished', countertopMaterial: 'Engineered quartz', thickness: 3 }, features: ['Consistent stone-inspired pattern', 'Easy-care surface', 'Versatile neutral palette'], tags: ['countertop', 'quartz', 'white'] },
    { name: 'Black Pearl Granite Countertop', slug: 'black-pearl-granite-countertop', category: 'countertops', brand: 'heritage-surface-co', price: 72, shortDescription: 'A dramatic dark granite with subtle mineral flecks.', description: 'A natural granite countertop option with a deep dark appearance for kitchens and bathrooms.', specifications: { material: 'Granite', color: 'Black with mineral flecks', finish: 'Polished', countertopMaterial: 'Natural stone', thickness: 3 }, features: ['Natural stone character', 'Polished finish', 'Distinctive dark appearance'], tags: ['countertop', 'granite', 'black'] },
    { name: 'Concrete Gray Quartz Countertop', slug: 'concrete-gray-quartz-countertop', category: 'countertops', brand: 'heritage-surface-co', price: 82, shortDescription: 'A modern gray quartz surface with a concrete-inspired look.', description: 'An engineered quartz surface that complements industrial, modern, and minimalist interiors.', specifications: { material: 'Quartz', color: 'Concrete gray', finish: 'Honed', countertopMaterial: 'Engineered quartz', thickness: 3 }, features: ['Modern neutral tone', 'Honed appearance', 'Low-maintenance surface'], tags: ['countertop', 'quartz', 'gray'] },
    { name: 'Calacatta Gold Quartz Countertop', slug: 'calacatta-gold-quartz-countertop', category: 'countertops', brand: 'heritage-surface-co', price: 99, shortDescription: 'A premium white quartz look with warm gold veining.', description: 'A statement quartz surface with warm veining for kitchen islands, bathroom counters, and feature areas.', specifications: { material: 'Quartz', color: 'White with gold and gray veining', finish: 'Polished', countertopMaterial: 'Engineered quartz', thickness: 3 }, features: ['Decorative veining', 'Bright background', 'Statement surface'], tags: ['countertop', 'quartz', 'gold veining'] },

    // SINKS
    { name: 'Undermount Ceramic Bathroom Sink', slug: 'undermount-ceramic-bathroom-sink', category: 'sinks', brand: 'homefixtures-select', price: 189, shortDescription: 'A clean-lined undermount sink for modern bathrooms.', description: 'A durable ceramic undermount sink designed to pair with a range of bathroom countertop styles.', specifications: { material: 'Ceramic', color: 'White', finish: 'Gloss', sinkType: 'Undermount', sinkShape: 'Rectangular' }, features: ['Smooth glazed finish', 'Undermount installation', 'Easy-to-clean design'], tags: ['sink', 'bathroom', 'ceramic'] },
    { name: 'Matte Black Vessel Bathroom Sink', slug: 'matte-black-vessel-bathroom-sink', category: 'sinks', brand: 'homefixtures-select', price: 229, shortDescription: 'A bold vessel sink with a matte black finish.', description: 'A contemporary vessel basin designed to create a focal point on bathroom countertops.', specifications: { material: 'Ceramic', color: 'Matte black', finish: 'Matte', sinkType: 'Vessel', sinkShape: 'Round' }, features: ['Above-counter installation', 'Contemporary silhouette', 'Distinctive matte finish'], tags: ['sink', 'bathroom', 'vessel sink'] },
    { name: 'Stainless Steel Single Bowl Kitchen Sink', slug: 'stainless-steel-single-bowl-kitchen-sink', category: 'sinks', brand: 'homefixtures-select', price: 279, shortDescription: 'A practical single-bowl sink for everyday kitchen use.', description: 'A stainless steel kitchen sink with a spacious single-bowl design for meal preparation and cleanup.', specifications: { material: 'Stainless steel', color: 'Brushed steel', finish: 'Brushed', sinkType: 'Undermount', sinkShape: 'Rectangular', numberOfBowls: 1 }, features: ['Single-bowl workspace', 'Brushed finish', 'Kitchen undermount design'], tags: ['sink', 'kitchen', 'stainless steel'] },
    { name: 'Double Bowl Drop-In Kitchen Sink', slug: 'double-bowl-drop-in-kitchen-sink', category: 'sinks', brand: 'homefixtures-select', price: 319, shortDescription: 'A double-bowl sink for flexible kitchen cleanup.', description: 'A drop-in kitchen sink with two bowls to separate washing, rinsing, and food preparation tasks.', specifications: { material: 'Stainless steel', color: 'Stainless steel', finish: 'Satin', sinkType: 'Drop-in', sinkShape: 'Rectangular', numberOfBowls: 2 }, features: ['Two-bowl configuration', 'Drop-in installation', 'Everyday kitchen utility'], tags: ['sink', 'kitchen', 'double bowl'] },
    { name: 'White Fireclay Farmhouse Sink', slug: 'white-fireclay-farmhouse-sink', category: 'sinks', brand: 'homefixtures-select', price: 649, shortDescription: 'A farmhouse-style sink with a bright white finish.', description: 'A fireclay apron-front sink designed for traditional and transitional kitchen layouts.', specifications: { material: 'Fireclay', color: 'White', finish: 'Gloss', sinkType: 'Farmhouse', sinkShape: 'Apron front', numberOfBowls: 1 }, features: ['Apron-front design', 'Glossy white finish', 'Large single bowl'], tags: ['sink', 'kitchen', 'farmhouse'] },

    // KITCHEN CABINETS
    { name: 'Shaker Style Kitchen Cabinet Set', slug: 'shaker-style-kitchen-cabinet-set', category: 'kitchen-cabinets', brand: 'northline-cabinetry', price: 3499, shortDescription: 'Timeless shaker cabinetry with practical storage.', description: 'A versatile shaker-style cabinet collection designed for coordinated kitchen renovations and new construction.', specifications: { material: 'Wood composite', color: 'Navy blue', finish: 'Satin', cabinetStyle: 'Shaker', numberOfDoors: 12, numberOfDrawers: 6, cabinetMaterial: 'Plywood' }, features: ['Shaker-style fronts', 'Coordinated cabinet set', 'Flexible kitchen layout'], tags: ['kitchen cabinets', 'shaker', 'cabinetry'] },
    { name: 'White Shaker Base Cabinet', slug: 'white-shaker-base-cabinet', category: 'kitchen-cabinets', brand: 'northline-cabinetry', price: 329, shortDescription: 'A versatile white base cabinet for modular kitchen plans.', description: 'A white shaker base cabinet designed to coordinate with a range of kitchen layouts and storage needs.', specifications: { material: 'Plywood', color: 'White', finish: 'Satin', cabinetStyle: 'Shaker', cabinetType: 'Base cabinet' }, features: ['Shaker door profile', 'Adjustable storage options', 'Coordinates with matching units'], tags: ['kitchen cabinets', 'base cabinet', 'white'] },
    { name: 'Navy Blue Shaker Wall Cabinet', slug: 'navy-blue-shaker-wall-cabinet', category: 'kitchen-cabinets', brand: 'northline-cabinetry', price: 279, shortDescription: 'A navy wall cabinet for coordinated kitchen storage.', description: 'A wall-mounted shaker cabinet offering upper kitchen storage in a rich navy finish.', specifications: { material: 'Plywood', color: 'Navy blue', finish: 'Satin', cabinetStyle: 'Shaker', cabinetType: 'Wall cabinet' }, features: ['Wall-mounted storage', 'Shaker door profile', 'Rich navy finish'], tags: ['kitchen cabinets', 'wall cabinet', 'navy'] },
    { name: 'Natural Oak Slab-Front Cabinet Set', slug: 'natural-oak-slab-front-cabinet-set', category: 'kitchen-cabinets', brand: 'northline-cabinetry', price: 4299, shortDescription: 'Modern oak-look cabinetry with clean slab fronts.', description: 'A contemporary cabinet collection with a natural oak appearance and streamlined slab-front styling.', specifications: { material: 'Plywood', color: 'Natural oak', finish: 'Wood grain', cabinetStyle: 'Slab', cabinetType: 'Cabinet set' }, features: ['Minimal slab fronts', 'Natural wood appearance', 'Modern kitchen styling'], tags: ['kitchen cabinets', 'oak', 'modern'] },
    { name: 'Warm Gray Shaker Cabinet Set', slug: 'warm-gray-shaker-cabinet-set', category: 'kitchen-cabinets', brand: 'northline-cabinetry', price: 3899, shortDescription: 'A soft gray shaker collection for transitional kitchens.', description: 'A coordinated shaker-style cabinet collection in a warm gray finish for versatile kitchen designs.', specifications: { material: 'Plywood', color: 'Warm gray', finish: 'Satin', cabinetStyle: 'Shaker', cabinetType: 'Cabinet set' }, features: ['Transitional shaker styling', 'Neutral gray finish', 'Coordinated cabinet collection'], tags: ['kitchen cabinets', 'gray', 'shaker'] }
  ];
  const products = {};
  const categorySkuCounters = {};
  for (const row of productRows) {
    const category = categories[row.category];
    const brand = brands[row.brand];
    categorySkuCounters[row.category] = (categorySkuCounters[row.category] || 0) + 1;
    const skuPrefix = row.category.toUpperCase().replace(/-/g, '').slice(0, 5);
    const sku = `HF-${skuPrefix}-${String(categorySkuCounters[row.category]).padStart(3, '0')}`;
    products[row.slug] = await upsertBy(Product, { slug: row.slug }, {
      name: row.name, slug: row.slug, description: row.description, shortDescription: row.shortDescription,
      category: category._id, brand: brand._id, price: row.price, currency: 'USD',
      images: [demoImage(row.slug, row.name)], thumbnail: demoImage(`${row.slug}-thumbnail`, row.name),
      specifications: row.specifications, stock: 10, inStock: true,
      sku, features: row.features, tags: row.tags, isActive: true, isFeatured: true,
      metaTitle: `${row.name} | HomeFixtures`, metaDescription: row.shortDescription
    });
  }

  // 5. Hero slides
  const heroRows = [
    { title: 'Welcome to HomeFixtures', subtitle: 'Your one-stop destination for premium kitchen and bath solutions.', ctaLabel: 'Explore Products', ctaLink: '/products', imageName: 'homefixtures-welcome' },
    { title: 'Designed for Everyday Living', subtitle: 'Discover vanities, tiles, countertops, sinks, and kitchen cabinets.', ctaLabel: 'Browse Collections', ctaLink: '/categories', imageName: 'kitchen-bath-collections' },
    { title: 'Quality for Every Project', subtitle: 'From a single-room refresh to an entire development, let us help bring your vision to life.', ctaLabel: 'Request a Quote', ctaLink: '/request-quote', imageName: 'homefixtures-projects' }
  ];
  for (let i = 0; i < heroRows.length; i++) {
    const row = heroRows[i];
    await upsertBy(HeroSlide, { title: row.title }, {
      title: row.title, subtitle: row.subtitle, image: { ...demoImage(row.imageName), publicId: `seed-placeholder/${row.imageName}` },
      ctaLabel: row.ctaLabel, ctaLink: row.ctaLink, isActive: true, displayOrder: i + 1
    });
  }

  // 6. Gallery / portfolio projects
  const galleryRows = [
    { title: 'Contemporary Double Vanity Bathroom', slug: 'contemporary-double-vanity-bathroom', category: 'vanities', projectType: 'Renovation', location: 'Albany, NY', product: 'modern-floating-double-vanity' },
    { title: 'Marble-Inspired Tile Installation', slug: 'marble-inspired-tile-installation', category: 'tiles', projectType: 'Residential', location: 'Capital Region, NY', product: 'carrara-look-porcelain-tile' },
    { title: 'Navy Shaker Kitchen Renovation', slug: 'navy-shaker-kitchen-renovation', category: 'kitchen-cabinets', projectType: 'Renovation', location: 'Upstate New York', product: 'shaker-style-kitchen-cabinet-set' }
  ];
  for (const row of galleryRows) {
    await upsertBy(Gallery, { slug: row.slug }, {
      title: row.title, slug: row.slug, description: `${row.title} featuring selected HomeFixtures products.`,
      category: categories[row.category]._id, products: [products[row.product]._id],
      location: row.location, projectType: row.projectType, completionDate: new Date(),
      coverImage: { ...demoImage(`${row.slug}-cover`, row.title), publicId: `seed-placeholder/${row.slug}-cover` },
      images: [{ ...demoImage(`${row.slug}-detail`, row.title), publicId: `seed-placeholder/${row.slug}-detail` }],
      isActive: true, isFeatured: true, displayOrder: galleryRows.indexOf(row) + 1
    });
  }

  // 7. Sample customer contact message
  await upsertBy(Message, { email: 'jordan.customer@example.com', subject: 'Question about kitchen cabinets' }, {
    name: 'Jordan Customer', email: 'jordan.customer@example.com', phone: '555-010-2020',
    subject: 'Question about kitchen cabinets',
    message: 'Hello, I am planning a kitchen renovation and would like more information about your shaker-style cabinet options. Thank you.',
    relatedProduct: products['shaker-style-kitchen-cabinet-set']._id,
    status: 'unread', replies: []
  });

  // 8. Sample quote request
  await upsertBy(Quote, { email: 'alex.homeowner@example.com', referenceNumber: 'HF-SEED-QUOTE-001' }, {
    name: 'Alex Homeowner', email: 'alex.homeowner@example.com', phone: '555-010-3030',
    address: { street: '100 Example Street', city: 'Albany', state: 'NY', zipCode: '12207', country: 'USA' },
    items: [
      { product: products['modern-floating-double-vanity']._id, productName: 'Modern Floating Double Vanity', quantity: 1, notes: 'Please provide available finishes.' },
      { product: products['calacatta-quartz-countertop']._id, productName: 'Calacatta Quartz Countertop', quantity: 2, notes: 'Estimate based on square feet to be confirmed.' }
    ],
    projectType: 'Renovation', projectDescription: 'Bathroom and kitchen refresh. This is sample seed data.',
    budget: { min: 3000, max: 8000 }, timeline: 'Within 3 months', status: 'pending',
    referenceNumber: 'HF-SEED-QUOTE-001', attachments: []
  });

  console.log('\nSeed completed successfully.');
  console.log('Models seeded: Admin, Brand, Category, Product, Gallery, HeroSlide, Message, Quote');
  console.log('Remember: seeded product/gallery/hero media URLs are placeholders, not real Cloudinary uploads.');
}

seed()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect().catch(() => {});
  });
