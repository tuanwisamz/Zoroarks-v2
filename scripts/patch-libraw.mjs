/**
 * LibRaw's connecting code writes small functions as text and runs them. The app's
 * security policy blocks that, so both places get ordinary functions that do the same.
 */
const changes = [
  [
    "new Function(_,d)",
    `((...given)=>{var known=Object.fromEntries(_.map((name,at)=>[name,given[at]]));return function(...args){` +
      `var destructors=i?[]:null,self,wired=[known.fn];if(r)wired.push(self=known.toClassParamWire(destructors,this));` +
      `var values=[];for(var at=0;at<o;++at)wired.push(values[at]=known["toArg"+at+"Wire"](destructors,args[at]));` +
      `var result=known.invoker(...wired);if(i)known.runDestructors(destructors);` +
      `else for(var at=r?1:2;at<e.length;++at)if(e[at].destructorFunction!==null)known[(at===1?"thisWired":"arg"+(at-2)+"Wired")+"_dtor"](at===1?self:values[at-2]);` +
      `if(t)return known.fromRetWire(result)}})`,
  ],
  [
    "new Function(Object.keys(u),v)(...Object.values(u))",
    `((handle,method,destructors,args)=>{var values=l.map((read,at)=>read(args+at*n)),result;` +
      `if(t===0)result=P.toValue(handle)(...values);else if(t===2)result=new (P.toValue(handle))(...values);` +
      `else if(t===3)result=values.at(-1);else result=P.toValue(handle)[dr(method)](...values);` +
      `return i.isVoid?undefined:Ui(s,destructors,result)})`,
  ],
];
export function patchLibraw(code) {
  for (const [from, to] of changes) {
    if (code.split(from).length !== 2) throw new Error("This version of libraw-wasm differs from the one scripts/patch-libraw.mjs was written for.");
    code = code.replace(from, () => to);
  }
  if (/new Function|\beval\(/.test(code)) throw new Error("libraw-wasm still runs text as code.");
  return code;
}
