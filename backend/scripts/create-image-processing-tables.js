/**
 * Create Image Processing Tables
 * รัน SQL migration เพื่อสร้าง tables สำหรับ image processing
 * 
 * Usage: node scripts/create-image-processing-tables.js
 */

require('dotenv').config();
const sql = require('mssql');
const fs = require('fs').promises;
const path = require('path');

// Database configuration
const dbConfig = {
    server: process.env.DB_HOST || '10.3.2.10',
    port: parseInt(process.env.DB_PORT) || 1433,
    database: process.env.DB_NAME || 'smart_room_booking',
    user: process.env.DB_USER || 'devadmin',
    password: process.env.DB_PASSWORD || '',
    options: {
        encrypt: false,
        trustServerCertificate: true,
        enableArithAbort: true,
    },
};

async function runMigration() {
    console.log('='.repeat(60));
    console.log('🚀 Creating Image Processing Tables');
    console.log('='.repeat(60));
    console.log('');

    let pool = null;

    try {
        // Connect to database
        console.log('⏳ Connecting to database...');
        pool = await sql.connect(dbConfig);
        console.log('✅ Connected to database');
        console.log('');

        // Read SQL file
        const sqlFile = path.join(__dirname, 'create-image-processing-tables.sql');
        console.log(`📖 Reading SQL file: ${sqlFile}`);
        const sqlScript = await fs.readFile(sqlFile, 'utf-8');
        console.log('✅ SQL file loaded');
        console.log('');

        // Split SQL script by GO statements
        const batches = sqlScript
            .split(/^\s*GO\s*$/gim)
            .map(b => b.trim())
            .filter(b => b.length > 0);

        console.log(`📝 Found ${batches.length} SQL batches to execute`);
        console.log('');

        // Execute each batch
        for (let i = 0; i < batches.length; i++) {
            const batch = batches[i];
            if (!batch || batch.trim().length === 0) continue;

            try {
                console.log(`⏳ Executing batch ${i + 1}/${batches.length}...`);
                await pool.request().query(batch);
                console.log(`✅ Batch ${i + 1} executed successfully`);
            } catch (batchErr) {
                // Some errors are expected (e.g., "table already exists")
                if (batchErr.message.includes('already exists') || 
                    batchErr.message.includes('already exist')) {
                    console.log(`⚠️  Batch ${i + 1}: ${batchErr.message.split('\n')[0]}`);
                } else {
                    throw batchErr;
                }
            }
        }

        console.log('');
        console.log('='.repeat(60));
        console.log('✅ Migration completed successfully!');
        console.log('='.repeat(60));
        console.log('');

        // Verify tables were created
        console.log('🔍 Verifying tables...');
        const tables = await pool.request().query(`
            SELECT TABLE_NAME 
            FROM INFORMATION_SCHEMA.TABLES 
            WHERE TABLE_NAME IN (
                'image_processing_logs',
                'image_processing_detections',
                'image_processing_statistics'
            )
            ORDER BY TABLE_NAME
        `);

        if (tables.recordset.length > 0) {
            console.log(`✅ Found ${tables.recordset.length} tables:`);
            tables.recordset.forEach((row, i) => {
                console.log(`   ${i + 1}. ${row.TABLE_NAME}`);
            });
        } else {
            console.log('⚠️  No tables found (may need to check manually)');
        }

        console.log('');

    } catch (err) {
        console.log('');
        console.log('='.repeat(60));
        console.log('❌ Migration failed!');
        console.log('='.repeat(60));
        console.log('');
        console.log('🔴 Error Details:');
        console.log(`   Message: ${err.message}`);
        console.log(`   Code: ${err.code || 'N/A'}`);
        console.log(`   Number: ${err.number || 'N/A'}`);
        console.log('');
        throw err;
    } finally {
        if (pool) {
            await pool.close();
            console.log('🔌 Connection closed');
        }
    }
}

// Run migration
runMigration()
    .then(() => {
        console.log('✅ All done!');
        process.exit(0);
    })
    .catch(err => {
        console.error('Fatal error:', err);
        process.exit(1);
    });





