'use strict';

function makeVerificationWorkerCode(summarizeReport) {
  return `const engine = makeMinesEngine();
          const summarize=(${summarizeReport.toString()});
          onmessage = ({data:{board,p,visible,proven,flags,numbers,hasCurrent,hasVerification,opening,confirmed,original,sameAsOpening}}) => {
            try {
              const current=hasCurrent?null:engine.inspect(p,visible,proven,flags,{opening,confirmed});
              if(current) postMessage({current});
              const draft=numbers && current?.status!=='invalid'?engine.materialize(p,visible):null;
              if(numbers) {
                // null 表示已确认矛盾；未取得验证结果时不允许据此清空草稿。
                const invalidDraft=current?.status==='invalid' || draft?.status==='invalid';
                postMessage({witness:invalidDraft?null:draft?.board});
              }
              if(!hasVerification) {
                const usable=current.status!=='invalid' && current.status!=='finished';
                const report=(numbers?(draft?.report??draft):usable&&engine.verifyPlayable(board,p,{visible,opening,marks:proven,flags,
                  confirmed,allowEmpty:true})) || {status:current.status};
                const verification=summarize(report);
                postMessage({verification,...(sameAsOpening?{openingVerification:verification}:{})});
              }
              if(original) {
                const report=engine.verifyPlayable(original.board,p,{visible:original.visible,opening:true,flags:original.flags,marks:original.flags,allowEmpty:true});
                postMessage({openingVerification:summarize(report)});
              }
              postMessage({done:true});
            } catch {postMessage({error:true,done:true});}
          };`;
}
