-- ============================================================
-- Image Processing Database Tables
-- สร้าง table สำหรับเก็บข้อมูล image processing
-- ============================================================

-- Table: image_processing_logs
-- เก็บ log การประมวลผลภาพแต่ละครั้ง
IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[dbo].[image_processing_logs]') AND type in (N'U'))
BEGIN
    CREATE TABLE [dbo].[image_processing_logs] (
        [id] BIGINT IDENTITY(1,1) PRIMARY KEY,
        [camera_id] VARCHAR(50) NULL,                    -- ID กล้อง (cam1, cam2, etc.)
        [snapshot_filename] NVARCHAR(255) NOT NULL,     -- ชื่อไฟล์ snapshot (cam1_20260216_133237.jpg)
        [snapshot_path] NVARCHAR(500) NULL,              -- path ไฟล์ snapshot (/snapshots/cam1_...)
        [annotated_filename] NVARCHAR(255) NULL,         -- ชื่อไฟล์ annotated (annotated_cam1_...)
        [annotated_path] NVARCHAR(500) NULL,             -- path ไฟล์ annotated
        [people_count] INT NOT NULL DEFAULT 0,          -- จำนวนคนที่ detect ได้
        [faces_count] INT NOT NULL DEFAULT 0,            -- จำนวนใบหน้าที่ detect ได้
        [confidence] DECIMAL(5,2) NULL,                  -- confidence score (0.00-1.00)
        [ai_model] NVARCHAR(100) NULL,                   -- AI model ที่ใช้ (coco-ssd, mobilenet_v2)
        [processing_time_ms] INT NULL,                    -- เวลาที่ใช้ประมวลผล (milliseconds)
        [image_width] INT NULL,                          -- ความกว้างภาพ (pixel)
        [image_height] INT NULL,                          -- ความสูงภาพ (pixel)
        [image_size_bytes] BIGINT NULL,                  -- ขนาดไฟล์ภาพ (bytes)
        [detection_details] NVARCHAR(MAX) NULL,           -- JSON details ของ detections
        [status] VARCHAR(20) DEFAULT 'success',          -- success, error, processing
        [error_message] NVARCHAR(MAX) NULL,                -- ข้อความ error (ถ้ามี)
        [created_at] DATETIME2 DEFAULT GETDATE(),         -- เวลาที่สร้าง record
        [updated_at] DATETIME2 DEFAULT GETDATE()          -- เวลาที่อัพเดท
    );

    -- Indexes
    CREATE INDEX [IX_image_processing_logs_created_at] ON [dbo].[image_processing_logs] ([created_at] DESC);
    CREATE INDEX [IX_image_processing_logs_camera_id] ON [dbo].[image_processing_logs] ([camera_id]);
    CREATE INDEX [IX_image_processing_logs_status] ON [dbo].[image_processing_logs] ([status]);
    
    PRINT 'Table [image_processing_logs] created successfully';
END
ELSE
BEGIN
    PRINT 'Table [image_processing_logs] already exists';
END
GO

-- Table: image_processing_detections
-- เก็บรายละเอียดแต่ละคนที่ detect ได้ (1 record = 1 คน)
IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[dbo].[image_processing_detections]') AND type in (N'U'))
BEGIN
    CREATE TABLE [dbo].[image_processing_detections] (
        [id] BIGINT IDENTITY(1,1) PRIMARY KEY,
        [log_id] BIGINT NOT NULL,                         -- FK to image_processing_logs.id
        [person_index] INT NOT NULL,                      -- ลำดับคน (0, 1, 2, ...)
        [confidence] DECIMAL(5,2) NOT NULL,               -- confidence score ของคนนี้
        [bbox_x] DECIMAL(10,6) NOT NULL,                 -- bounding box x (normalized 0-1)
        [bbox_y] DECIMAL(10,6) NOT NULL,                 -- bounding box y (normalized 0-1)
        [bbox_width] DECIMAL(10,6) NOT NULL,            -- bounding box width (normalized 0-1)
        [bbox_height] DECIMAL(10,6) NOT NULL,           -- bounding box height (normalized 0-1)
        [head_center_x] DECIMAL(10,6) NULL,              -- ตำแหน่งหัว center x (normalized)
        [head_center_y] DECIMAL(10,6) NULL,              -- ตำแหน่งหัว center y (normalized)
        [head_radius] DECIMAL(10,6) NULL,                -- รัศมีวงกลมรอบหัว (normalized)
        [detected_at_scale] INT NULL,                    -- resolution ที่ detect ได้ (1920, 1280, 800, 480)
        [created_at] DATETIME2 DEFAULT GETDATE()
    );

    -- Foreign Key
    ALTER TABLE [dbo].[image_processing_detections]
        ADD CONSTRAINT [FK_image_processing_detections_log_id]
        FOREIGN KEY ([log_id]) REFERENCES [dbo].[image_processing_logs]([id])
        ON DELETE CASCADE;

    -- Indexes
    CREATE INDEX [IX_image_processing_detections_log_id] ON [dbo].[image_processing_detections] ([log_id]);
    CREATE INDEX [IX_image_processing_detections_confidence] ON [dbo].[image_processing_detections] ([confidence] DESC);
    
    PRINT 'Table [image_processing_detections] created successfully';
END
ELSE
BEGIN
    PRINT 'Table [image_processing_detections] already exists';
END
GO

-- Table: image_processing_statistics
-- สรุปสถิติรายวัน/รายชั่วโมง (optional - สำหรับ dashboard)
IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[dbo].[image_processing_statistics]') AND type in (N'U'))
BEGIN
    CREATE TABLE [dbo].[image_processing_statistics] (
        [id] BIGINT IDENTITY(1,1) PRIMARY KEY,
        [camera_id] VARCHAR(50) NULL,
        [stat_date] DATE NOT NULL,                        -- วันที่
        [stat_hour] INT NULL,                             -- ชั่วโมง (0-23, NULL = ทั้งวัน)
        [total_captures] INT DEFAULT 0,                   -- จำนวนครั้งที่ capture
        [total_people_detected] INT DEFAULT 0,            -- จำนวนคนทั้งหมดที่ detect
        [avg_people_per_capture] DECIMAL(10,2) NULL,      -- เฉลี่ยคนต่อ capture
        [max_people] INT NULL,                            -- จำนวนคนสูงสุด
        [min_people] INT NULL,                            -- จำนวนคนต่ำสุด
        [avg_confidence] DECIMAL(5,2) NULL,               -- confidence เฉลี่ย
        [avg_processing_time_ms] DECIMAL(10,2) NULL,      -- เวลาประมวลผลเฉลี่ย
        [created_at] DATETIME2 DEFAULT GETDATE(),
        [updated_at] DATETIME2 DEFAULT GETDATE(),
        
        -- Unique constraint: 1 record per camera per date per hour
        CONSTRAINT [UQ_image_processing_statistics] UNIQUE ([camera_id], [stat_date], [stat_hour])
    );

    -- Indexes
    CREATE INDEX [IX_image_processing_statistics_stat_date] ON [dbo].[image_processing_statistics] ([stat_date] DESC);
    CREATE INDEX [IX_image_processing_statistics_camera_id] ON [dbo].[image_processing_statistics] ([camera_id]);
    
    PRINT 'Table [image_processing_statistics] created successfully';
END
ELSE
BEGIN
    PRINT 'Table [image_processing_statistics] already exists';
END
GO

PRINT '';
PRINT '============================================================';
PRINT 'All tables created successfully!';
PRINT '============================================================';
PRINT '';
PRINT 'Tables:';
PRINT '  1. image_processing_logs - เก็บ log การประมวลผลแต่ละครั้ง';
PRINT '  2. image_processing_detections - เก็บรายละเอียดแต่ละคนที่ detect';
PRINT '  3. image_processing_statistics - สรุปสถิติรายวัน/รายชั่วโมง';
PRINT '';





