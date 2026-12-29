import sys, concurrent.futures as cf, pyarrow as pa, pyarrow.compute as pc, pyarrow.fs as fs, pyarrow.parquet as pq
W,S,E,N = 11.44,3.79,11.58,3.94
R='overturemaps-us-west-2/release/2026-12-16.0/'
def go(path,out,cols=None):
    s3=fs.S3FileSystem(anonymous=True,region='us-west-2')
    def look(p):
        f=pq.ParquetFile(s3.open_input_file(p)); md=f.metadata
        ix={md.schema.column(i).path:i for i in range(md.num_columns)}
        st=lambda g,k: md.row_group(g).column(ix['bbox.'+k]).statistics
        gs=[g for g in range(md.num_row_groups) if st(g,'xmin').min<=E and st(g,'xmax').max>=W and st(g,'ymin').min<=N and st(g,'ymax').max>=S]
        return f.read_row_groups(gs) if gs else None
    files=[f.path for f in s3.get_file_info(fs.FileSelector(R+path)) if f.path.endswith('.parquet')]
    with cf.ThreadPoolExecutor(16) as ex: ts=[t for t in ex.map(look,files) if t is not None]
    t=pa.concat_tables(ts,promote_options='permissive'); b=t.column('bbox').combine_chunks()
    k=pc.and_(pc.and_(pc.less_equal(b.field('xmin'),E),pc.greater_equal(b.field('xmax'),W)),pc.and_(pc.less_equal(b.field('ymin'),N),pc.greater_equal(b.field('ymax'),S)))
    t=t.filter(k); pq.write_table(t,out); print(out,t.num_rows,flush=True)
go(sys.argv[1],sys.argv[2])
