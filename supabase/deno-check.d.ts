// Type-only bridge for checking the hosted Deno sources with the repository tsc.
declare var Deno: {env:{get:(name:string)=>string|undefined};serve:(handler:(request:Request)=>Response|Promise<Response>)=>void}
interface ImportMeta { readonly main: boolean }
