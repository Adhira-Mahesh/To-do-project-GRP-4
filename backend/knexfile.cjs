require('dotenv').config();

module.exports = {
  development: {
    client: 'pg',

    connection: {
      connectionString: process.env.DATABASE_URL,
      ssl: {
        rejectUnauthorized: false
      }
    },

    migrations: {
      directory: '../database/migrations'
    },

    seeds: {
      directory: '../database/seeds'
    }
  }
};