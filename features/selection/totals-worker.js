'use strict';

const selectionTotalsWorkerCode=`const engine=makeMinesEngine();
        onmessage=({data:{p,visible,known,weights}})=>postMessage(engine.selectionTotals(p,visible,known,weights));`;
