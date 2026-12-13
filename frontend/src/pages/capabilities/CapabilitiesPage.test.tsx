import { screen, fireEvent, waitFor } from '@testing-library/react';
import { expect, it, vi, afterEach } from 'vitest';
import { render,jsonResponse } from '../../test/render';
import CapabilitiesPage from './CapabilitiesPage';

afterEach(()=>{vi.unstubAllGlobals()});
it('separates registration and availability and refreshes on request',async()=>{
 const fetcher=vi.fn(async()=>jsonResponse({servers:[{name:'atlas',status:'lazy',configured:true,reachable:null,registered:true,count:2,available:false,last_success:null}],tools:['tool_search'],context:{profile:'default',model:'demo',workspace:'/workspace',skills:[],memory:[],sessions:[]}}));
 vi.stubGlobal('fetch',fetcher);
 render(<CapabilitiesPage/>);
 expect(await screen.findByText('atlas')).toBeInTheDocument();
 expect(screen.getByText('demo')).toBeInTheDocument();
 expect(screen.getByText('No')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:/Refresh MCP/}));
 await waitFor(()=>expect(fetcher).toHaveBeenCalledWith('/api/profiles/default/capabilities/refresh',expect.objectContaining({method:'POST'})));
});
