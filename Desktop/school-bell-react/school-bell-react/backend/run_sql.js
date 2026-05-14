import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool } from './src/db/pool.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function runSqlFile() {
  try {
    console.log('Reading SQL file...');
    const sqlPath = path.join(__dirname, 'fix_schedule_fixed.sql');
    const sqlContent = fs.readFileSync(sqlPath, 'utf8');
    
    console.log('Connecting to database...');
    const connection = await pool.getConnection();
    
    console.log('Executing SQL script...');
    const statements = sqlContent
      .split(';')
      .map(stmt => stmt.trim())
      .filter(stmt => stmt.length > 0 && !stmt.startsWith('--'));
    
    for (const statement of statements) {
      if (statement.trim()) {
        console.log('Executing:', statement.substring(0, 100) + '...');
        await connection.execute(statement);
      }
    }
    
    console.log('SQL script executed successfully!');
    connection.release();
    
  } catch (error) {
    console.error('Error executing SQL:', error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

runSqlFile();
