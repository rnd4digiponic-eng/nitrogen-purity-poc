<?php
namespace App\Http\Middleware;
use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;
class AttachRequestId {public function handle(Request$request,Closure$next):Response{$id=$request->headers->get('X-Request-ID');if(!$id||strlen($id)>64||!preg_match('/^[A-Za-z0-9._:-]+$/',$id))$id=(string)Str::uuid();$request->attributes->set('request_id',$id);$response=$next($request);if($response instanceof JsonResponse){$body=$response->getData(true);if(is_array($body)){$body['meta']=is_array($body['meta']??null)?$body['meta']:[];$body['meta']['request_id']=$id;$response->setData($body);}}$response->headers->set('X-Request-ID',$id);return$response;}}
