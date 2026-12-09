// index.js
const express = require('express');
const dotenv = require('dotenv');
const cookieParser = require('cookie-parser');
const fs = require('fs');
const http = require('http');
const path = require('path');
const helmet = require('helmet');
const mongoSanitize = require('express-mongo-sanitize');
const compression = require('compression');
const cors = require('cors');

dotenv.config();

// ============================================================
// APPLICATION INITIALIZATION
// ============================================================

const app = express();
const server = http.createServer(app);

const PORT = Number(process.env.PORT) || 8280;
const NODE_ENV = process.env.NODE_ENV || 'development';
const API_PREFIX = '/api/v1';

const isProduction = NODE_ENV.toLowerCase() === 'production';

// ============================================================
// DATABASE
// ============================================================

const connectDB = require('./config/connectDb');

connectDB().catch((error) => {
  console.error('❌ MongoDB connection failed:', error.message);
});

// ============================================================
// CORS CONFIGURATION
// ============================================================
// IMPORTANT:
//   The frontend (src/api/api.js) uses `withCredentials: true` because the
//   backend sets the refresh token as an httpOnly cookie. That REQUIRES:
//     • credentials: true
//     • an explicit origin (never '*')
//     • Access-Control-Allow-Credentials: true in the response
// ============================================================

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/$/, ''))
  .filter(Boolean);

// Fallback for local dev if env var is missing
const allowedOrigins = ALLOWED_ORIGINS.length
  ? ALLOWED_ORIGINS
  : [
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      'http://localhost:8280',
      'http://127.0.0.1:8280',
    ];

console.log('🔄 Allowed CORS origins:', allowedOrigins);

const corsOptions = {
  origin: (origin, callback) => {
    // Same-origin, curl, Postman — no Origin header
    if (!origin) return callback(null, true);

    const normalized = origin.replace(/\/$/, '');

    if (allowedOrigins.includes(normalized)) {
      return callback(null, true);
    }

    // In dev, accept any localhost / 127.0.0.1 port (never in production)
    if (
      !isProduction &&
      /^(https?:\/\/)(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalized)
    ) {
      return callback(null, true);
    }

    console.log('❌ CORS blocked for origin:', origin);
    return callback(new Error(`Not allowed by CORS: ${origin}`));
  },

  credentials: true, // ← REQUIRED because the frontend sends cookies

  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],

  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'Accept',
    'Origin',
    'X-Requested-With',
    'X-Language',
  ],

  exposedHeaders: ['Content-Length', 'Content-Disposition'],

  preflightContinue: false,
  optionsSuccessStatus: 204,
  maxAge: 86400,
};

// Preflight MUST be registered before any route
app.options('*', cors(corsOptions));
app.use(cors(corsOptions));

// ============================================================
// REQUEST MIDDLEWARE
// ============================================================

app.use(compression());

app.use(cookieParser());

app.use(express.json({ limit: '50mb' }));

app.use(express.urlencoded({ extended: true, limit: '50mb' }));

app.use(mongoSanitize());

// ============================================================
// REQUEST LOGGING (DEVELOPMENT)
// ============================================================

if (!isProduction) {
  app.use((req, res, next) => {
    const start = Date.now();

    res.on('finish', () => {
      console.log(
        `[HTTP] ${req.method} ${req.originalUrl} ` +
          `${res.statusCode} - ${Date.now() - start}ms`
      );
    });

    next();
  });
}

// ============================================================
// STATIC FILES
// ============================================================

const uploadsDirectory = path.join(__dirname, 'uploads');

if (!fs.existsSync(uploadsDirectory)) {
  fs.mkdirSync(uploadsDirectory, { recursive: true });
}

app.use(
  '/uploads',
  express.static(uploadsDirectory, {
    maxAge: isProduction ? '1y' : 0,
    setHeaders(res) {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    },
  })
);

// ============================================================
// HEALTH CHECK
// ============================================================

app.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    status: 'healthy',
    service: 'Folio API',
    environment: NODE_ENV,
    timestamp: new Date().toISOString(),
  });
});

// ============================================================
// API ROOT
// ============================================================

app.get(API_PREFIX, (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Folio API is running',
    version: '1.0.0',
    environment: NODE_ENV,
  });
});

// ============================================================
// RECURSIVE ROUTE LOADER
// ============================================================
// Sorting rule inside each directory:
//   1. public.js   — mounted at <base>/public  (must come BEFORE index.js)
//   2. index.js    — mounted at <base>
//   3. everything else alphabetically
//
// This guarantees /api/v1/category/public is matched by the public
// router before the admin /:id catch-all can intercept it.
// ============================================================

const routeDirectory = path.join(__dirname, 'routes');

function fileWeight(name) {
  if (name === 'public.js') return 0;
  if (name === 'index.js') return 1;
  return 2;
}

function loadRoutes(directory, basePath = '') {
  if (!fs.existsSync(directory)) {
    console.warn(`⚠️ Routes directory not found: ${directory}`);
    return;
  }

  const entries = fs
    .readdirSync(directory, { withFileTypes: true })
    .sort((a, b) => {
      const diff = fileWeight(a.name) - fileWeight(b.name);
      if (diff !== 0) return diff;
      return a.name.localeCompare(b.name);
    });

  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      loadRoutes(fullPath, `${basePath}/${entry.name}`);
      continue;
    }

    if (!entry.isFile() || !entry.name.endsWith('.js')) {
      continue;
    }

    let mountPath = basePath;

    if (entry.name === 'public.js') {
      mountPath = `${basePath}/public`;
    } else if (entry.name !== 'index.js') {
      const routeName = entry.name.replace(/\.js$/, '');
      mountPath = `${basePath}/${routeName}`;
    }

    try {
      const route = require(fullPath);

      if (typeof route !== 'function') {
        console.warn(`⚠️ Skipping invalid route export: ${fullPath}`);
        continue;
      }

      const fullRoutePath = `${API_PREFIX}${mountPath}`;

      app.use(fullRoutePath, route);

      console.log(`✅ Loaded route: ${fullRoutePath}`);
    } catch (error) {
      console.error(`❌ Failed to load route: ${fullPath}`, error);
      throw error;
    }
  }
}

loadRoutes(routeDirectory);

// ============================================================
// 404 HANDLER
// ============================================================

app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: {
      message: 'Route not found',
      path: req.originalUrl,
    },
  });
});

// ============================================================
// GLOBAL ERROR HANDLER
// ============================================================

app.use((error, req, res, next) => {
  console.error('❌ API Error:', error.message);

  if (error.stack && !isProduction) {
    console.error(error.stack);
  }

  // Preserve HttpError status codes and payload shapes
  const statusCode = error.statusCode || error.status || 500;

  // CORS errors surface as a 403 instead of a generic 500
  if (typeof error.message === 'string' && error.message.startsWith('Not allowed by CORS')) {
    return res.status(403).json({
      success: false,
      error: {
        message: 'Origin not allowed by CORS policy',
        status: 403,
        code: 'CORS_ORIGIN_BLOCKED',
      },
    });
  }

  // Backend controllers throw HttpError with .toJSON()
  if (typeof error.toJSON === 'function') {
    return res.status(statusCode).json(error.toJSON());
  }

  res.status(statusCode).json({
    success: false,
    error: {
      message:
        isProduction && statusCode === 500
          ? 'Internal server error'
          : error.message || 'Internal server error',
      status: statusCode,
      code: error.code || 'INTERNAL_ERROR',
    },
  });
});

// ============================================================
// SERVER STARTUP
// ============================================================

server.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('==========================================');
  console.log('🚀 FOLIO API SERVER STARTED');
  console.log('==========================================');
  console.log(`📍 Port: ${PORT}`);
  console.log(`🌍 Environment: ${NODE_ENV}`);
  console.log(`🌐 Host: 0.0.0.0`);
  console.log(`🔗 API: http://localhost:${PORT}${API_PREFIX}`);
  console.log(`❤️  Health: http://localhost:${PORT}/health`);
  console.log(`🍪 Credentials: Enabled`);
  console.log(`🔐 CORS Origins: ${allowedOrigins.join(', ')}`);
  console.log('==========================================');
  console.log('');
});

// ============================================================
// GRACEFUL SHUTDOWN
// ============================================================

let shuttingDown = false;

async function gracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log(`🔄 ${signal} received. Closing Folio server...`);

  server.close(async (serverError) => {
    if (serverError) {
      console.error('❌ Server shutdown error:', serverError);
      process.exitCode = 1;
    }

    try {
      const mongoose = require('mongoose');
      await mongoose.connection.close();
      console.log('✅ MongoDB connection closed');
    } catch (error) {
      console.error('❌ MongoDB shutdown error:', error.message);
      process.exitCode = 1;
    }

    console.log('✅ Folio server shutdown complete');
    process.exit(process.exitCode || 0);
  });

  setTimeout(() => {
    console.error('⚠️ Forced shutdown after timeout');
    process.exit(1);
  }, 10000).unref();
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// ============================================================
// PROCESS ERROR HANDLERS
// ============================================================

process.on('uncaughtException', (error) => {
  console.error('❌ Uncaught Exception:', error);
  gracefulShutdown('UNCAUGHT_EXCEPTION');
});

process.on('unhandledRejection', (reason) => {
  console.error('❌ Unhandled Promise Rejection:', reason);
  gracefulShutdown('UNHANDLED_REJECTION');
});

// ============================================================
// EXPORTS
// ============================================================

module.exports = { app, server };