// Using built-in fetch (Node.js 18+)

async function testAPI() {
  try {
    console.log('Testing health endpoint...');
    const healthResponse = await fetch('http://localhost:4000/api/health');
    console.log('Health status:', healthResponse.status);
    console.log('Health response:', await healthResponse.json());
    
    console.log('\nTesting login...');
    const loginResponse = await fetch('http://localhost:4000/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'admin123' })
    });
    console.log('Login status:', loginResponse.status);
    const loginData = await loginResponse.json();
    console.log('Login response:', loginData);
    
    if (loginData.token) {
      const headers = { 'Authorization': `Bearer ${loginData.token}` };
      
      console.log('\nTesting schedule endpoint (with auth)...');
      const scheduleResponse = await fetch('http://localhost:4000/api/schedule', { headers });
      console.log('Schedule status:', scheduleResponse.status);
      const scheduleData = await scheduleResponse.json();
      console.log('Schedule response (first 2 days):', JSON.stringify(scheduleData.slice(0, 2), null, 2));
      
      console.log('\nTesting today-with-rings endpoint...');
      const todayResponse = await fetch('http://localhost:4000/api/schedule/today-with-rings', { headers });
      console.log('Today-with-rings status:', todayResponse.status);
      if (todayResponse.status !== 200) {
        const errorText = await todayResponse.text();
        console.log('Today-with-rings error:', errorText);
      } else {
        const todayData = await todayResponse.json();
        console.log('Today-with-rings response:', JSON.stringify(todayData, null, 2));
      }
      
      console.log('\nTesting check-status endpoint...');
      const checkResponse = await fetch('http://localhost:4000/api/check-status', { headers });
      console.log('Check-status status:', checkResponse.status);
      if (checkResponse.status !== 200) {
        const errorText = await checkResponse.text();
        console.log('Check-status error:', errorText);
      } else {
        const checkData = await checkResponse.json();
        console.log('Check-status response:', JSON.stringify(checkData, null, 2));
      }
    }
    
  } catch (error) {
    console.error('Error testing API:', error);
  }
}

testAPI();
