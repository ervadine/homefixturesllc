
// config/connectDb.js

const mongoose = require("mongoose");
const logger = require("./logger.config");

let reconnectTimer = null;
let isConnecting = false;

/**
 * Connect to MongoDB Atlas / MongoDB
 */
const connectDB = async () => {
  // Prevent multiple simultaneous connection attempts
  if (isConnecting) {
    logger.warn("⚠️ MongoDB connection attempt already in progress.");
    return;
  }

  // If already connected, don't connect again
  if (mongoose.connection.readyState === 1) {
    logger.info("✅ MongoDB is already connected.");
    return mongoose.connection;
  }

  isConnecting = true;

  let uri;

  try {
    // DATABASE_URL takes priority
    uri = process.env.DATABASE_URL || process.env.MONGODB_URI;

    if (!uri) {
      throw new Error(
        "DATABASE_URL or MONGODB_URI environment variable is required"
      );
    }

    // Validate MongoDB URI
    if (
      !uri.startsWith("mongodb://") &&
      !uri.startsWith("mongodb+srv://")
    ) {
      throw new Error(
        "Invalid MongoDB connection string. Must start with mongodb:// or mongodb+srv://"
      );
    }

    const isAtlas = uri.startsWith("mongodb+srv://");

    logger.info("🔌 Attempting to connect to MongoDB...");
    logger.info(
      `📦 Using database: ${isAtlas ? "MongoDB Atlas" : "Local MongoDB"}`
    );

    /*
     * Do NOT log the real username/password.
     */
    const safeUri = uri.replace(
      /^(mongodb(?:\+srv)?:\/\/)([^@]+)@/,
      "$1<credentials>@"
    );

    logger.info(`📝 Connection URI: ${safeUri}`);

    /*
     * Mongoose 7/8 does not require:
     *
     * useNewUrlParser
     * useUnifiedTopology
     *
     * They are intentionally removed.
     */
    const options = {
      serverSelectionTimeoutMS: 15000,
      socketTimeoutMS: 45000,
      connectTimeoutMS: 15000,

      maxPoolSize: 10,
      minPoolSize: 5,

      retryWrites: true,
      retryReads: true,

      w: "majority",

      heartbeatFrequencyMS: 10000,
    };

    const conn = await mongoose.connect(uri, options);

    logger.info("==========================================");
    logger.info("✅ MongoDB Connected Successfully!");
    logger.info("==========================================");

    logger.info(`🖥️ Host: ${conn.connection.host}`);
    logger.info(`📊 Database: ${conn.connection.name}`);
    logger.info(`🔢 Port: ${conn.connection.port}`);

    /*
     * Test that the database is actually accessible.
     */
    try {
      await conn.connection.db.command({ ping: 1 });
      logger.info("🏓 MongoDB ping successful!");
    } catch (pingError) {
      logger.warn(
        `⚠️ MongoDB connected but ping failed: ${pingError.message}`
      );
    }

    /*
     * Count collections.
     */
    try {
      const collections =
        await conn.connection.db.listCollections().toArray();

      logger.info(`📁 Collections: ${collections.length}`);
    } catch (collectionError) {
      logger.warn(
        `⚠️ Could not list collections: ${collectionError.message}`
      );
    }

    isConnecting = false;

    /*
     * Register connection events only once.
     */
    registerConnectionEvents();

    return conn;
  } catch (error) {
    isConnecting = false;

    logger.error("==========================================");
    logger.error(`❌ Database connection failed: ${error.message}`);
    logger.error("==========================================");

    /*
     * MongoDB authentication error
     */
    if (
      error.name === "MongoServerError" &&
      (error.code === 18 ||
        error.message.toLowerCase().includes("authentication failed") ||
        error.message.toLowerCase().includes("bad auth"))
    ) {
      logger.error("🔐 MongoDB Atlas authentication failed.");
      logger.error(
        "💡 Check the MongoDB Atlas database username and password."
      );
      logger.error(
        "💡 Verify that the database user exists in Atlas."
      );
      logger.error(
        "💡 Verify that the user has permission to access haitian_platform."
      );
    }

    /*
     * MongoDB server selection error
     */
    else if (error.name === "MongoServerSelectionError") {
      logger.error("🌐 MongoDB server selection failed.");
      logger.error(
        "💡 Check MongoDB Atlas Network Access / IP Allowlist."
      );
      logger.error(
        "💡 Make sure your current IP address is allowed in MongoDB Atlas."
      );
    }

    /*
     * Network error
     */
    else if (error.name === "MongoNetworkError") {
      logger.error("🌐 MongoDB network error.");
      logger.error(
        "💡 Check your internet connection and MongoDB Atlas Network Access."
      );
    }

    /*
     * Timeout
     */
    else if (
      error.name === "MongooseServerSelectionError" ||
      error.message.toLowerCase().includes("timeout")
    ) {
      logger.error("⏱️ MongoDB connection timeout.");
      logger.error(
        "💡 Check MongoDB Atlas Network Access and cluster status."
      );
    }

    /*
     * Invalid URI
     */
    else if (
      error.message.toLowerCase().includes("invalid") ||
      error.message.toLowerCase().includes("uri")
    ) {
      logger.error("🔗 Invalid MongoDB connection URI.");
      logger.error(
        "💡 Check DATABASE_URL in your .env file."
      );
    }

    /*
     * Retry connection.
     */
    scheduleReconnect();

    return null;
  }
};

/**
 * Register MongoDB connection events.
 */
let eventsRegistered = false;

const registerConnectionEvents = () => {
  if (eventsRegistered) {
    return;
  }

  eventsRegistered = true;

  mongoose.connection.on("connected", () => {
    logger.info("🟢 MongoDB connection established.");
  });

  mongoose.connection.on("error", (error) => {
    logger.error(
      `❌ MongoDB connection error: ${error.message}`
    );
  });

  mongoose.connection.on("disconnected", () => {
    logger.warn("🟠 MongoDB disconnected.");
  });

  mongoose.connection.on("reconnected", () => {
    logger.info("🟢 MongoDB reconnected.");
  });
};

/**
 * Retry MongoDB connection after 5 seconds.
 */
const scheduleReconnect = () => {
  if (reconnectTimer) {
    return;
  }

  logger.info("🔄 Retrying MongoDB connection in 5 seconds...");

  reconnectTimer = setTimeout(async () => {
    reconnectTimer = null;

    logger.info("🔄 Retrying MongoDB connection...");

    await connectDB();
  }, 5000);
};

/**
 * Graceful shutdown
 */
const gracefulShutdown = async (signal) => {
  try {
    logger.info(`🛑 Received ${signal}. Closing MongoDB connection...`);

    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }

    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }

    logger.info(
      "✅ MongoDB connection closed through app termination."
    );

    process.exit(0);
  } catch (error) {
    logger.error(
      `❌ Error closing MongoDB connection: ${error.message}`
    );

    process.exit(1);
  }
};

process.on("SIGINT", () => gracefulShutdown("SIGINT"));
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));

module.exports = connectDB;

