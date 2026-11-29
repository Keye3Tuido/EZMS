'use strict';

const draftTotalsWorkerCode=`const engine=makeMinesEngine();
          onmessage=({data:{p,visible}})=>{
            try {postMessage(engine.possibleMineTotals(p,visible));}
            catch {postMessage({status:'error'});}
          };`;
