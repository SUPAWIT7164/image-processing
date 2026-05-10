/**
 * Test Database Connection
 * ทดสอบการเชื่อมต่อ SQL Server database
 * 
 * Usage: node scripts/test-db-connection.js
 */

require('dotenv').config();
const sql = require('mssql');

// Database configuration from .env
const dbConfig = {
    server: process.env.DB_HOST || '10.3.2.10',
    port: parseInt(process.env.DB_PORT) || 1433,
    database: process.env.DB_NAME || 'smart_room_booking',
    user: process.env.DB_USER || 'devadmin',
    password: process.env.DB_PASSWORD || '',
    options: {
        encrypt: false, // ใช้ true ถ้าเป็น Azure SQL
        trustServerCertificate: true, // ใช้ true สำหรับ self-signed cert
        enableArithAbort: true,
        connectionTimeout: 30000, // 30 seconds
        requestTimeout: 30000,
    },
    pool: {
        max: 10,
        min: 0,
        idleTimeoutMillis: 30000,
    },
};

async function testConnection() {
    console.log('='.repeat(60));
    console.log('🔍 Testing Database Connection');
    console.log('='.repeat(60));
    console.log('');

    // แสดง config (ซ่อน password)
    console.log('📋 Configuration:');
    console.log(`   Server: ${dbConfig.server}`);
    console.log(`   Port: ${dbConfig.port}`);
    console.log(`   Database: ${dbConfig.database}`);
    console.log(`   User: ${dbConfig.user}`);
    console.log(`   Password: ${'*'.repeat(dbConfig.password.length)}`);
    console.log('');

    let pool = null;

    try {
        // ===== Step 1: Connect =====
        console.log('⏳ Step 1: Connecting to database...');
        pool = await sql.connect(dbConfig);
        console.log('✅ Connection successful!');
        console.log('');

        // ===== Step 2: Test Query =====
        console.log('⏳ Step 2: Testing query (SELECT @@VERSION)...');
        const result = await pool.request().query('SELECT @@VERSION AS version, GETDATE() AS currentTime');
        
        if (result.recordset && result.recordset.length > 0) {
            const row = result.recordset[0];
            console.log('✅ Query successful!');
            console.log(`   SQL Server Version: ${row.version.split('\n')[0]}`);
            console.log(`   Current Time: ${row.currentTime}`);
        }
        console.log('');

        // ===== Step 3: Test Database Info =====
        console.log('⏳ Step 3: Getting database information...');
        const dbInfo = await pool.request().query(`
            SELECT 
                DB_NAME() AS database_name,
                SUSER_SNAME() AS login_user,
                @@SERVERNAME AS server_name,
                @@VERSION AS sql_version
        `);
        
        if (dbInfo.recordset && dbInfo.recordset.length > 0) {
            const info = dbInfo.recordset[0];
            console.log('✅ Database info retrieved:');
            console.log(`   Database: ${info.database_name}`);
            console.log(`   Current User: ${info.login_user}`);
            console.log(`   Server: ${info.server_name}`);
        }
        console.log('');

        // ===== Step 4: List Tables (optional) =====
        console.log('⏳ Step 4: Listing tables in database...');
        const tables = await pool.request().query(`
            SELECT TABLE_NAME 
            FROM INFORMATION_SCHEMA.TABLES 
            WHERE TABLE_TYPE = 'BASE TABLE'
            ORDER BY TABLE_NAME
        `);
        
        if (tables.recordset && tables.recordset.length > 0) {
            console.log(`✅ Found ${tables.recordset.length} tables:`);
            tables.recordset.forEach((row, i) => {
                console.log(`   ${i + 1}. ${row.TABLE_NAME}`);
            });
        } else {
            console.log('⚠️  No tables found in database');
        }
        console.log('');

        // ===== Success Summary =====
        console.log('='.repeat(60));
        console.log('✅ Database connection test PASSED!');
        console.log('='.repeat(60));
        console.log('');
        console.log('📊 Connection Details:');
        console.log(`   State: ${pool.connected ? 'Connected' : 'Disconnected'}`);
        console.log(`   Pool Size: ${pool.pool ? pool.pool.size : 'N/A'}`);
        console.log('');

        return true;

    } catch (err) {
        console.log('');
        console.log('='.repeat(60));
        console.log('❌ Database connection test FAILED!');
        console.log('='.repeat(60));
        console.log('');
        console.log('🔴 Error Details:');
        console.log(`   Code: ${err.code || 'N/A'}`);
        console.log(`   Message: ${err.message}`);
        console.log(`   Number: ${err.number || 'N/A'}`);
        console.log(`   State: ${err.state || 'N/A'}`);
        console.log(`   Class: ${err.class || 'N/A'}`);
        console.log('');

        // Common error messages
        if (err.code === 'ETIMEOUT' || err.code === 'ECONNREFUSED') {
            console.log('💡 Troubleshooting:');
            console.log('   1. ตรวจสอบว่า SQL Server เปิดอยู่และ accessible');
            console.log('   2. ตรวจสอบ IP address และ port (1433)');
            console.log('   3. ตรวจสอบ firewall rules');
            console.log('   4. ตรวจสอบว่า SQL Server อนุญาต remote connections');
        } else if (err.code === 'ELOGIN') {
            console.log('💡 Troubleshooting:');
            console.log('   1. ตรวจสอบ username และ password');
            console.log('   2. ตรวจสอบว่า user มีสิทธิ์เข้าถึง database');
        } else if (err.code === 'EREQUEST') {
            console.log('💡 Troubleshooting:');
            console.log('   1. ตรวจสอบว่า database name ถูกต้อง');
            console.log('   2. ตรวจสอบว่า user มีสิทธิ์ query');
        }

        console.log('');
        return false;

    } finally {
        // Close connection
        if (pool) {
            try {
                await pool.close();
                console.log('🔌 Connection closed');
            } catch (closeErr) {
                console.warn('⚠️  Error closing connection:', closeErr.message);
            }
        }
    }
}

// Run test
testConnection()
    .then(success => {
        process.exit(success ? 0 : 1);
    })
    .catch(err => {
        console.error('Fatal error:', err);
        process.exit(1);
    });

