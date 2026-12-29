/**
 * LibreOffice's connecting code needs six changes before the app can use it:
 *
 * 1. It writes small functions as text and runs them, which the app's security policy
 *    blocks. Both places get ordinary functions that do the same.
 * 2. It finds its settings only in an older kind of worker than the ones the app uses.
 * 3. Its first helper thread looks through all fonts, at the same time as the main one. A
 *    helper cannot read files: it asks the main one, 65,000 times. When the helper came first,
 *    a busy computer needed minutes, or stopped for good. So the first helper has to wait until
 *    the main one is free. By then the fonts are known, and nothing is left to do.
 * 4. While the main one waits for a helper, it sleeps and answers only at the next tick of the
 *    system clock, 16 ms apart on Windows. Told that it cannot sleep, it answers at once.
 * 5. It keeps 4 helper threads ready. More than that cannot start while it is busy, and it
 *    would wait for them forever, so it gets 8.
 * 6. Helpers that wait for more than 10 seconds, as in Firefox on a busy computer, write
 *    about it in the console. That is not a problem, so they keep quiet.
 */
const changes = [
  [
    "var invokerFn=newFunc(Function,args)(...closureArgs);",
    `var known=Object.fromEntries(args.slice(0,-1).map((name,at)=>[name,closureArgs[at]]));` +
      `var invokerFn=function(...given){checkArgCount(given.length,minArgs,expectedArgCount,humanName,throwBindingError);` +
      `var destructors=needsDestructorStack?[]:null;var wired=[cppTargetFunc],self;` +
      `if(isClassMethodFunc)wired.push(self=argTypes[1]["toWireType"](destructors,this));` +
      `var values=[];for(var at=0;at<expectedArgCount;++at)wired.push(values[at]=argTypes[at+2]["toWireType"](destructors,given[at]));` +
      `var rv=cppInvokerFunc(...wired);if(needsDestructorStack)runDestructors(destructors);` +
      `else for(var at=isClassMethodFunc?1:2;at<argTypes.length;++at)if(argTypes[at].destructorFunction!==null)argTypes[at].destructorFunction(at===1?self:values[at-2]);` +
      `if(returns)return argTypes[0]["fromWireType"](rv)};`,
  ],
  [
    "var invokerFunction=newFunc(Function,params)(...args);",
    `var invokerFunction=function(obj,func,destructorsRef,place){var values=[],shift=0;` +
      `for(var at=0;at<argCount;++at){values.push(types[at].readValueFromPointer(place+shift));shift+=types[at].argPackAdvance}` +
      `var rv=kind===1?new func(...values):func.call(...(kind===0?[obj]:[]),...values);` +
      `if(!retType.isVoid)return emval_returnValue(retType,destructorsRef,rv)};`,
  ],
  ['var Module=typeof Module!="undefined"?Module:{};', "var Module=globalThis.Module??{};", 2],
  [
    "worker.postMessage(msg,threadParams.transferList);return 0",
    "var begin=()=>worker.postMessage(msg,threadParams.transferList);if(PThread.firstWaits===undefined){PThread.firstWaits=true;setTimeout(begin)}else begin();return 0",
  ],
  ["__emscripten_thread_init(tb,!ENVIRONMENT_IS_WORKER,1,!ENVIRONMENT_IS_WEB,2097152,false)", "__emscripten_thread_init(tb,1,1,0,2097152,false)"],
  ["var shown=false;for(var dep in runDependencyTracking){", "var shown=false;for(var dep in {}){"],
  ["var pthreadPoolSize=4;", "var pthreadPoolSize=8;"],
];

export function patchSoffice(code) {
  for (const [from, to, times = 1] of changes) {
    if (code.split(from).length !== times + 1) throw new Error("This version of LibreOffice differs from the one scripts/patch-soffice.mjs was written for.");
    code = code.replaceAll(from, () => to);
  }
  if (/new Function|\beval\(|newFunc\(Function/.test(code)) throw new Error("LibreOffice still runs text as code.");
  return code;
}
