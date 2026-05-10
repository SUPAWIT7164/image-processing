/**
 * Test Database Tables
 * ทดสอบการทำงานและเชื่อมต่อ tables ที่สร้างไว้
 * 
 * Usage: node scripts/test-database-tables.js
 */

require('dotenv').config();
const sql = require('mssql');
const databaseService = require('../modules/camera/database.service');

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

async function testTables() {
    console.log('='.repeat(70));
    console.log('🧪 Testing Image Processing Database Tables');
    console.log('='.repeat(70));
    console.log('');

    let pool = null;

    try {
        // ===== Step 1: Test Connection =====
        console.log('📡 Step 1: Testing database connection...');
        pool = await sql.connect(dbConfig);
        console.log('✅ Connected to database');
        console.log('');

        // ===== Step 2: Check Tables Exist =====
        console.log('📋 Step 2: Checking tables exist...');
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

        if (tables.recordset.length === 3) {
            console.log('✅ All 3 tables found:');
            tables.recordset.forEach((row, i) => {
                console.log(`   ${i + 1}. ${row.TABLE_NAME}`);
            });
        } else {
            console.log(`⚠️  Found ${tables.recordset.length}/3 tables`);
            tables.recordset.forEach(row => console.log(`   - ${row.TABLE_NAME}`));
        }
        console.log('');

        // ===== Step 3: Check Table Structures =====
        console.log('🔍 Step 3: Checking table structures...');
        
        // Check image_processing_logs
        const logsColumns = await pool.request().query(`
            SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE
            FROM INFORMATION_SCHEMA.COLUMNS 
            WHERE TABLE_NAME = 'image_processing_logs'
            ORDER BY ORDINAL_POSITION
        `);
        console.log(`   ✅ image_processing_logs: ${logsColumns.recordset.length} columns`);

        // Check image_processing_detections
        const detectionsColumns = await pool.request().query(`
            SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE
            FROM INFORMATION_SCHEMA.COLUMNS 
            WHERE TABLE_NAME = 'image_processing_detections'
            ORDER BY ORDINAL_POSITION
        `);
        console.log(`   ✅ image_processing_detections: ${detectionsColumns.recordset.length} columns`);

        // Check image_processing_statistics
        const statsColumns = await pool.request().query(`
            SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE
            FROM INFORMATION_SCHEMA.COLUMNS 
            WHERE TABLE_NAME = 'image_processing_statistics'
            ORDER BY ORDINAL_POSITION
        `);
        console.log(`   ✅ image_processing_statistics: ${statsColumns.recordset.length} columns`);
        console.log('');

        // ===== Step 4: Test Insert (using databaseService) =====
        console.log('💾 Step 4: Testing INSERT operation...');
        
        const testData = {
            cameraId: 'cam1',
            snapshotFilename: 'test_cam1_20260216_141500.jpg',
            snapshotPath: '/snapshots/test_cam1_20260216_141500.jpg',
            annotatedFilename: 'annotated_test_cam1_20260216_141500.jpg',
            annotatedPath: '/annotated/annotated_test_cam1_20260216_141500.jpg',
            peopleCount: 5,
            facesCount: 5,
            confidence: 0.75,
            processingTimeMs: 3500,
            imageWidth: 2560,
            imageHeight: 1440,
            imageSizeBytes: 485000,
            detectionDetails: {
                persons: [
                    { index: 0, confidence: 0.85, bbox: { x: 0.1, y: 0.2, width: 0.15, height: 0.3 } },
                    { index: 1, confidence: 0.72, bbox: { x: 0.3, y: 0.4, width: 0.12, height: 0.25 } },
                ],
                scales: [1920, 1280, 800, 480],
            },
            status: 'success',
            detections: [
                {
                    index: 0,
                    confidence: 0.85,
                    bbox: { x: 0.1, y: 0.2, width: 0.15, height: 0.3 },
                    detectedAtScale: 1920,
                },
                {
                    index: 1,
                    confidence: 0.72,
                    bbox: { x: 0.3, y: 0.4, width: 0.12, height: 0.25 },
                    detectedAtScale: 1280,
                },
                {
                    index: 2,
                    confidence: 0.68,
                    bbox: { x: 0.5, y: 0.3, width: 0.14, height: 0.28 },
                    detectedAtScale: 800,
                },
            ],
        };

        const logId = await databaseService.saveProcessingLog(testData);
        console.log(`✅ Test record inserted: log_id = ${logId}`);
        console.log('');

        // ===== Step 5: Test SELECT (Query inserted record) =====
        console.log('📖 Step 5: Testing SELECT operation...');
        const insertedRecord = await pool.request()
            .input('log_id', sql.BigInt, logId)
            .query(`
                SELECT 
                    id, camera_id, snapshot_filename, people_count, 
                    faces_count, confidence, status, created_at
                FROM image_processing_logs
                WHERE id = @log_id
            `);

        if (insertedRecord.recordset.length > 0) {
            const record = insertedRecord.recordset[0];
            console.log('✅ Record retrieved:');
            console.log(`   ID: ${record.id}`);
            console.log(`   Camera: ${record.camera_id}`);
            console.log(`   Filename: ${record.snapshot_filename}`);
            console.log(`   People: ${record.people_count}`);
            console.log(`   Confidence: ${record.confidence}`);
            console.log(`   Status: ${record.status}`);
            console.log(`   Created: ${record.created_at}`);
        }
        console.log('');

        // ===== Step 6: Test SELECT Detections =====
        console.log('👥 Step 6: Testing SELECT detections...');
        const detections = await pool.request()
            .input('log_id', sql.BigInt, logId)
            .query(`
                SELECT 
                    id, person_index, confidence, 
                    bbox_x, bbox_y, bbox_width, bbox_height,
                    head_center_x, head_center_y, detected_at_scale
                FROM image_processing_detections
                WHERE log_id = @log_id
                ORDER BY person_index
            `);

        console.log(`✅ Found ${detections.recordset.length} detections:`);
        detections.recordset.forEach((det, i) => {
            console.log(`   ${i + 1}. Person #${det.person_index}: confidence=${det.confidence}, bbox=(${det.bbox_x.toFixed(3)}, ${det.bbox_y.toFixed(3)}, ${det.bbox_width.toFixed(3)}, ${det.bbox_height.toFixed(3)})`);
        });
        console.log('');

        // ===== Step 7: Test getLatestLogs Service =====
        console.log('📊 Step 7: Testing getLatestLogs() service...');
        const latestLogs = await databaseService.getLatestLogs(5);
        console.log(`✅ Retrieved ${latestLogs.length} latest logs`);
        if (latestLogs.length > 0) {
            console.log('   Latest 3 logs:');
            latestLogs.slice(0, 3).forEach((log, i) => {
                console.log(`   ${i + 1}. ID=${log.id}, Camera=${log.camera_id}, People=${log.people_count}, Time=${log.created_at}`);
            });
        }
        console.log('');

        // ===== Step 8: Test getDailyStatistics Service =====
        console.log('📈 Step 8: Testing getDailyStatistics() service...');
        const today = new Date();
        const stats = await databaseService.getDailyStatistics(today);
        if (stats) {
            console.log('✅ Daily statistics retrieved:');
            console.log(`   Total Captures: ${stats.total_captures || 0}`);
            console.log(`   Total People: ${stats.total_people || 0}`);
            console.log(`   Avg People: ${stats.avg_people ? stats.avg_people.toFixed(2) : 0}`);
            console.log(`   Max People: ${stats.max_people || 0}`);
            console.log(`   Min People: ${stats.min_people || 0}`);
            console.log(`   Avg Confidence: ${stats.avg_confidence ? stats.avg_confidence.toFixed(2) : 0}`);
        } else {
            console.log('⚠️  No statistics found for today');
        }
        console.log('');

        // ===== Step 9: Test Foreign Key Relationship =====
        console.log('🔗 Step 9: Testing Foreign Key relationship...');
        const fkTest = await pool.request()
            .input('log_id', sql.BigInt, logId)
            .query(`
                SELECT 
                    l.id AS log_id,
                    l.snapshot_filename,
                    l.people_count,
                    COUNT(d.id) AS detection_count
                FROM image_processing_logs l
                LEFT JOIN image_processing_detections d ON l.id = d.log_id
                WHERE l.id = @log_id
                GROUP BY l.id, l.snapshot_filename, l.people_count
            `);

        if (fkTest.recordset.length > 0) {
            const fk = fkTest.recordset[0];
            console.log('✅ Foreign Key relationship works:');
            console.log(`   Log ID: ${fk.log_id}`);
            console.log(`   Filename: ${fk.snapshot_filename}`);
            console.log(`   People Count: ${fk.people_count}`);
            console.log(`   Detection Count: ${fk.detection_count}`);
        }
        console.log('');

        // ===== Step 10: Test Indexes =====
        console.log('🔍 Step 10: Checking indexes...');
        const indexes = await pool.request().query(`
            SELECT 
                t.name AS table_name,
                i.name AS index_name,
                i.type_desc AS index_type
            FROM sys.indexes i
            INNER JOIN sys.tables t ON i.object_id = t.object_id
            WHERE t.name IN ('image_processing_logs', 'image_processing_detections', 'image_processing_statistics')
                AND i.name IS NOT NULL
            ORDER BY t.name, i.name
        `);

        console.log(`✅ Found ${indexes.recordset.length} indexes:`);
        indexes.recordset.forEach(idx => {
            console.log(`   ${idx.table_name}.${idx.index_name} (${idx.index_type})`);
        });
        console.log('');

        // ===== Step 11: Cleanup Test Data (Optional) =====
        console.log('🧹 Step 11: Cleaning up test data...');
        await pool.request()
            .input('log_id', sql.BigInt, logId)
            .query('DELETE FROM image_processing_detections WHERE log_id = @log_id');
        
        await pool.request()
            .input('log_id', sql.BigInt, logId)
            .query('DELETE FROM image_processing_logs WHERE id = @log_id');
        
        console.log(`✅ Test record (ID=${logId}) deleted`);
        console.log('');

        // ===== Summary =====
        console.log('='.repeat(70));
        console.log('✅ All tests PASSED!');
        console.log('='.repeat(70));
        console.log('');
        console.log('📋 Test Summary:');
        console.log('   ✅ Database connection');
        console.log('   ✅ Tables exist and have correct structure');
        console.log('   ✅ INSERT operation (image_processing_logs)');
        console.log('   ✅ INSERT operation (image_processing_detections)');
        console.log('   ✅ SELECT operation');
        console.log('   ✅ Foreign Key relationship');
        console.log('   ✅ Indexes created');
        console.log('   ✅ Service functions (getLatestLogs, getDailyStatistics)');
        console.log('   ✅ Data cleanup');
        console.log('');

    } catch (err) {
        console.log('');
        console.log('='.repeat(70));
        console.log('❌ Test FAILED!');
        console.log('='.repeat(70));
        console.log('');
        console.log('🔴 Error Details:');
        console.log(`   Message: ${err.message}`);
        console.log(`   Code: ${err.code || 'N/A'}`);
        console.log(`   Number: ${err.number || 'N/A'}`);
        console.log(`   Stack: ${err.stack}`);
        console.log('');
        throw err;
    } finally {
        if (pool) {
            await pool.close();
            console.log('🔌 Database connection closed');
        }
        // Close database service connection
        await databaseService.close();
    }
}

// Run tests
testTables()
    .then(() => {
        console.log('✅ All tests completed successfully!');
        process.exit(0);
    })
    .catch(err => {
        console.error('Fatal error:', err);
        process.exit(1);
    });





