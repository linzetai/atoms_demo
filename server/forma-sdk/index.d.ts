export interface FormaClient {
  account:{
    status(operation?:string):Promise<{loggedIn:boolean;display:string;available:number;freeRemaining:number;guestDaily:number;networkDaily:number;guestReason?:string;cost:number;prices:Record<string,number>}>
    login():Promise<boolean>
    logout():Promise<boolean>
    switchAccount():Promise<boolean>
  }
  functions:{call<T=unknown>(name:string,input?:unknown,options?:{signal?:AbortSignal}):Promise<T>}
  data:{
    create(collection:string,fields:Record<string,unknown>,key?:string):Promise<{id:number}>
    list(collection:string):Promise<Array<{id:number}&Record<string,unknown>>>
    update(collection:string,id:number,fields:Record<string,unknown>):Promise<{id:number}>
    delete(collection:string,id:number):Promise<{id:number}>
  }
}
export interface FormaServer {
  model:{chat(messages:Array<{role:'system'|'user'|'assistant';content:string}>):Promise<string>}
}
declare global {interface Window {Forma:FormaClient}}
export declare const forma:FormaClient
export declare function createClient(runtime?:FormaClient):FormaClient
export declare function createServer(context:unknown):FormaServer
export declare function defineFunctions(actions:Record<string,(input:unknown,sdk:FormaServer)=>Promise<unknown>>):Record<string,Function>
