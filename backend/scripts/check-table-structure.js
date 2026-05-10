/**
 * Check existing table structure
 */
require('dotenv').config();
const sql = require('mssql');

const dbConfig = {
    server: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    options: {
        encrypt: false,
        trustServerCertificate: true,
    },
};

async function checkTable() {
    const pool = await sql.connect(dbConfig);
    try {
        const result = await pool.request().query(`
            SELECT COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH, IS_NULLABLE
            FROM INFORMATION_SCHEMA.COLUMNS 
            WHERE TABLE_NAME = 'people_count_logs'
            ORDER BY ORDINAL_POSITION
        `);
        console.log(JSON.stringify(result.recordset, null, 2));
    } finally {
        await pool.close();
    }
}

checkTable().catch(console.error);





