(() => {
 const video=document.getElementById('login-video'), image=document.getElementById('login-holiday-image');
 if(!video||!image)return;
 let holiday=null;
 function display(value){if(value===holiday)return;holiday=value;image.hidden=!value;video.hidden=value;if(value)video.pause();else video.play().catch(()=>{});}
 async function update(){try{const response=await fetch('/api/login-seasonal-visual',{cache:'no-store'});if(!response.ok)throw Error();const result=await response.json();if(typeof result.holiday!=='boolean')throw Error();display(result.holiday);}catch{display(Date.now()<Date.parse('2027-01-03T23:00:00Z'));}}
 void update();setInterval(update,60000);
})();
