import { request as httpRequest } from "node:http";

// Set a real Host header (Fetch normalizes it) and count encoded body bytes.
export function planningLoopback(port, path, {method="GET",data,cookie,from,host}) {
  const contents=data ? JSON.stringify(data) : null;
  return new Promise((resolve,reject)=>{
    const req=httpRequest({host:"127.0.0.1",port,method,path,headers:{
      host,origin:from,...(cookie?{cookie}:{}),
      ...(contents?{"content-type":"application/json","content-length":Buffer.byteLength(contents)}:{}),
    }},res=>{
      const chunks=[];
      res.on("data",chunk=>chunks.push(chunk));
      res.on("error",reject);
      res.on("end",()=>{
        const text=Buffer.concat(chunks).toString();
        let body;
        try{body=JSON.parse(text);}catch{body=text;}
        resolve({status:res.statusCode,body,cookieHeader:res.headers["set-cookie"]?.[0]});
      });
    });
    req.setTimeout(15000,()=>req.destroy(new Error("Loopback request timed out.")));
    req.on("error",reject);
    req.end(contents??undefined);
  });
}
